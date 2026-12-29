import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { authenticate, generateSecureToken, requireRole, sha256 } from "../lib/auth.js";
import { createNotification, recordAuditLog, type NotificationInput } from "../lib/audit.js";
import { applyCompletion, completionSchema, type CompletionInput } from "../lib/completion.js";
import { fail, forbidden, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { realtimeHub } from "../lib/realtime.js";
import { reference } from "../lib/reference.js";
import { ownedVehicle, syncPulse } from "../lib/ownership.js";
import { offerFits } from "./bookings.js";

export const ASSISTANCE = {
  SAFE_TOW: ["Safe Tow", "سحب آمن"],
  JUMP_START: ["Jump Start", "تشغيل البطارية بالوصلة"],
  FLAT_TYRE: ["Flat Tyre", "إطار مثقوب"],
  BATTERY_EMERGENCY: ["Battery Emergency", "طوارئ البطارية"],
  FUEL_ASSISTANCE: ["Fuel Assistance", "توصيل وقود"],
} as const;
type Assistance = keyof typeof ASSISTANCE;
const assistance = z.enum(Object.keys(ASSISTANCE) as [Assistance, ...Assistance[]]);

const OPEN = ["QUOTE_REQUESTED", "QUOTED", "SUBMITTED", "ACCEPTED", "ASSIGNED", "ON_THE_WAY", "ARRIVED"];
const WITH_DRIVER = ["ASSIGNED", "ON_THE_WAY", "ARRIVED"];
const DRIVER_LINK_HOURS = 12;

/** Straight-line distance, labelled as such everywhere it is shown. */
function directKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

type PriceRule = { priceModel: string; priceEgp: number | null; includedKm: number | null; perKmEgp: number | null };

/** A price is shown only when the partner's own rule gives one. Otherwise it is a quote. */
export function roadsidePrice(rule: PriceRule, towKm: number | null): number | null {
  if (rule.priceModel === "FIXED") return rule.priceEgp;
  if (rule.priceModel === "DISTANCE" && rule.priceEgp !== null && rule.perKmEgp !== null && towKm !== null) {
    return Math.ceil(rule.priceEgp + Math.max(0, towKm - (rule.includedKm ?? 0)) * rule.perKmEgp);
  }
  return null;
}

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

const include = {
  customer: { include: { user: { select: { id: true, name: true, phone: true } } } },
  vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true, color: true, plateNumber: true } },
  partner: { select: { id: true, userId: true, businessName: true, businessNameAr: true, phone: true, coverPath: true } },
} satisfies Prisma.RoadsideRequestInclude;
type Full = Prisma.RoadsideRequestGetPayload<{ include: typeof include }>;

const label = (r: Full) => ASSISTANCE[r.assistanceType as Assistance] ?? [r.assistanceType, r.assistanceType];

function view(r: Full, role: string) {
  const { customer, partner, driverTokenHash, driverTokenExpiresAt, driverLatitude, driverLongitude, driverLocationAt, ...rest } = r;
  const open = OPEN.includes(r.status);
  // Location and phone are shared for the active job only.
  const partnerAfter = role === "PARTNER" && !open;
  return {
    ...rest,
    ...(partnerAfter ? { latitude: null, longitude: null } : {}),
    label: label(r)[0],
    labelAr: label(r)[1],
    isOpen: open,
    driverLinkActive: Boolean(
      driverTokenHash && driverTokenExpiresAt && driverTokenExpiresAt > new Date() && WITH_DRIVER.includes(r.status)
    ),
    driverLocation:
      driverLatitude !== null && driverLongitude !== null && r.status === "ON_THE_WAY"
        ? { latitude: driverLatitude, longitude: driverLongitude, updatedAt: driverLocationAt }
        : null,
    partner: {
      id: partner.id,
      businessName: partner.businessName,
      businessNameAr: partner.businessNameAr,
      phone: partner.phone,
      coverUrl: fileUrl(partner.coverPath),
    },
    customer: { id: customer.id, name: customer.user.name, phone: partnerAfter ? null : customer.user.phone },
  };
}

async function load(id: string, user: { accountType: string; customerId?: string; partnerId?: string }) {
  const r = (await prisma.roadsideRequest.findUnique({ where: { id }, include })) ?? notFound("Request");
  if (user.accountType === "CUSTOMER" && r.customerId !== user.customerId) forbidden();
  if (user.accountType === "PARTNER" && r.partnerId !== user.partnerId) forbidden();
  return r;
}

function broadcast(r: Full) {
  const payload = { requestId: r.id };
  realtimeHub.publish({ type: "roadside.updated", targetPartnerId: r.partnerId, targetRoles: ["ADMIN", "PARTNER"], payload });
  realtimeHub.publish({ type: "roadside.updated", targetUserIds: [r.customer.user.id], payload });
}

const toCustomer = (r: Full, title: string, titleAr: string, extra: Partial<NotificationInput> = {}) =>
  createNotification({
    priority: 2,
    vehicleId: r.vehicleId,
    userId: r.customer.user.id,
    type: "ROADSIDE_UPDATED",
    title,
    titleAr,
    body: `${label(r)[0]} · ${r.partner.businessName}`,
    bodyAr: `${label(r)[1]} · ${r.partner.businessNameAr ?? r.partner.businessName}`,
    deepLink: `/roadside/${r.id}`,
    referenceId: r.id,
    ...extra,
  });

const toPartner = (r: Full, title: string, titleAr: string, extra: Partial<NotificationInput> = {}) =>
  createNotification({
    userId: r.partner.userId,
    type: "ROADSIDE_UPDATED",
    title,
    titleAr,
    body: `${r.reference} · ${label(r)[0]} · ${r.vehicle.make} ${r.vehicle.model}`,
    bodyAr: `${r.reference} · ${label(r)[1]} · ${r.vehicle.make} ${r.vehicle.model}`,
    deepLink: `/roadside?id=${r.id}`,
    referenceId: r.id,
    priority: 2,
    ...extra,
  });

/** Moves a request only from an allowed state, and only if nobody else moved it first. */
async function move(
  db: Prisma.TransactionClient,
  r: { id: string; status: string },
  from: string[],
  to: string,
  data: Prisma.RoadsideRequestUncheckedUpdateManyInput = {}
) {
  if (!from.includes(r.status)) {
    fail(400, "INVALID_STATUS_TRANSITION", "This step is not available now", "هذه الخطوة غير متاحة الآن");
  }
  const moved = await db.roadsideRequest.updateMany({ where: { id: r.id, status: r.status }, data: { ...data, status: to } });
  if (moved.count === 0) {
    fail(409, "STATE_CHANGED", "This request was just updated. Refresh and try again.", "تم تحديث الطلب للتو. حدّث الصفحة.");
  }
  await db.notification.updateMany({ where: { referenceId: r.id, isAction: true, resolvedAt: null }, data: { resolvedAt: new Date() } });
}

async function complete(r: Full, input: CompletionInput, actorId: string) {
  if (r.priceEgp !== null && input.finalAmountEgp > r.priceEgp) {
    fail(409, "PRICE_NEEDS_APPROVAL", `The customer accepted EGP ${r.priceEgp}`, `العميل وافق على ${r.priceEgp} جنيه فقط`);
  }
  const service = await prisma.serviceCatalog.findFirst({ where: { category: "ROADSIDE", routeKey: r.assistanceType } });
  await prisma.$transaction(async (tx) => {
    await move(tx, r, ["ARRIVED"], "COMPLETED", {
      completedAt: new Date(),
      finalAmountEgp: input.finalAmountEgp,
      completionSummary: input.summary,
      driverTokenHash: null,
      driverLatitude: null,
      driverLongitude: null,
    });
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: r.vehicleId } });
    await applyCompletion(
      tx,
      {
        key: `roadside:${r.id}`,
        vehicle,
        customerId: r.customerId,
        partner: r.partner,
        service: service ?? { name: label(r)[0], nameAr: label(r)[1], category: "ROADSIDE", createsRecord: true, routeKey: r.assistanceType },
        actorId,
      },
      input
    );
  });
  await syncPulse(r.vehicleId);
  await toCustomer(r, "Roadside service completed", "اكتملت خدمة الطريق");
  broadcast(r);
}

/** The driver link opens one job without an account. It ends with the job or after a few hours. */
async function driverJob(request: { headers: Record<string, unknown> }): Promise<Full> {
  const token = String(request.headers["x-job-token"] ?? "");
  const r = token
    ? await prisma.roadsideRequest.findFirst({
        where: { driverTokenHash: sha256(token), driverTokenExpiresAt: { gt: new Date() }, status: { in: WITH_DRIVER } },
        include,
      })
    : null;
  return r ?? fail(404, "JOB_LINK_INVALID", "This job link has ended or is not valid", "رابط المهمة انتهى أو غير صالح");
}

const driverView = (r: Full) => ({
  reference: r.reference,
  status: r.status,
  label: label(r)[0],
  labelAr: label(r)[1],
  vehicle: r.vehicle,
  pickup: { latitude: r.latitude, longitude: r.longitude, text: r.addressText },
  destination:
    r.destinationLatitude !== null
      ? { latitude: r.destinationLatitude, longitude: r.destinationLongitude, text: r.destinationText }
      : null,
  notes: r.notes,
  customer: { name: r.customer.user.name, phone: r.customer.user.phone },
  partnerName: r.partner.businessName,
  partnerPhone: r.partner.phone,
  priceEgp: r.priceEgp,
});

export async function roadsideRoutes(app: FastifyInstance) {
  const customer = { preHandler: [requireRole("CUSTOMER")] };
  const partner = { preHandler: [requireRole("PARTNER")] };

  // ---------- Customer ----------

  app.get("/roadside/providers", customer, async (request) => {
    const q = z
      .object({
        vehicleId: z.string(),
        type: assistance,
        lat: latitude,
        lng: longitude,
        destLat: latitude.optional(),
        destLng: longitude.optional(),
      })
      .parse(request.query);
    const vehicle = await ownedVehicle(request.user.customerId, q.vehicleId);
    const towKm =
      q.destLat !== undefined && q.destLng !== undefined ? directKm(q, { lat: q.destLat, lng: q.destLng }) : null;
    const offers = await prisma.partnerService.findMany({
      where: {
        activeStatus: true,
        service: { category: "ROADSIDE", routeKey: q.type, activeStatus: true },
        partner: { status: "ACTIVE" },
      },
      include: { branch: true, partner: { include: { branches: { where: { status: "ACTIVE" } } } } },
    });
    const items = offers
      .filter((o) => offerFits(o.compatibleMakes, vehicle.make))
      .map((o) => {
        const branch = o.branch ?? o.partner.branches[0];
        const lat = branch?.latitude ?? null;
        const lng = branch?.longitude ?? null;
        return {
          partnerId: o.partner.id,
          businessName: o.partner.businessName,
          businessNameAr: o.partner.businessNameAr,
          isSterzoSelect: o.partner.isSterzoSelect,
          city: branch?.city ?? null,
          latitude: lat,
          longitude: lng,
          directKm: lat !== null && lng !== null ? directKm(q, { lat, lng }) : null,
          priceEgp: roadsidePrice(o, towKm),
          notes: o.notes,
        };
      })
      .sort((a, b) => (a.directKm ?? Infinity) - (b.directKm ?? Infinity));
    return { towDirectKm: towKm, items };
  });

  app.post("/roadside", customer, async (request, reply) => {
    const customerId = request.user.customerId!;
    const { expectedPriceEgp, ...body } = z
      .object({
        vehicleId: z.string(),
        partnerId: z.string(),
        assistanceType: assistance,
        latitude,
        longitude,
        addressText: z.string().trim().max(300).optional(),
        destinationLatitude: latitude.optional(),
        destinationLongitude: longitude.optional(),
        destinationText: z.string().trim().max(300).optional(),
        notes: z.string().trim().max(500).optional(),
        expectedPriceEgp: z.number().nullable().optional(),
      })
      .parse(request.body);
    const vehicle = await ownedVehicle(customerId, body.vehicleId);
    const hasDestination = body.destinationLatitude !== undefined && body.destinationLongitude !== undefined;
    if (body.assistanceType === "SAFE_TOW" && !hasDestination) {
      fail(400, "DESTINATION_REQUIRED", "Choose where the vehicle should go", "اختر وجهة السيارة");
    }
    const offer = await prisma.partnerService.findFirst({
      where: {
        partnerId: body.partnerId,
        activeStatus: true,
        partner: { status: "ACTIVE" },
        service: { category: "ROADSIDE", routeKey: body.assistanceType },
      },
    });
    if (!offer || !offerFits(offer.compatibleMakes, vehicle.make)) {
      fail(404, "OFFER_UNAVAILABLE", "This provider is not available now", "مقدم الخدمة غير متاح الآن");
    }
    const active = await prisma.roadsideRequest.findFirst({
      where: { vehicleId: vehicle.id, customerId, status: { in: OPEN } },
    });
    if (active) fail(409, "REQUEST_ALREADY_OPEN", "You already have an open roadside request", "لديك طلب مساعدة مفتوح بالفعل");

    const towKm = hasDestination
      ? directKm(
          { lat: body.latitude, lng: body.longitude },
          { lat: body.destinationLatitude!, lng: body.destinationLongitude! }
        )
      : null;
    const price = roadsidePrice(offer!, towKm);
    if (expectedPriceEgp !== undefined && expectedPriceEgp !== price) {
      fail(409, "PRICE_CHANGED", "The provider updated this price. Review it and confirm again.", "تم تحديث السعر. راجعه وأكد مرة أخرى.");
    }
    const created = await prisma.roadsideRequest.create({
      data: {
        ...body,
        customerId,
        reference: reference("RS"),
        priceModel: offer!.priceModel,
        priceEgp: price,
        status: price === null ? "QUOTE_REQUESTED" : "SUBMITTED",
      },
      include,
    });
    if (price === null) await toPartner(created, "Roadside quote needed", "مطلوب عرض سعر لخدمة طريق", { isAction: true });
    else await toPartner(created, "Roadside request", "طلب مساعدة على الطريق", { isAction: true });
    broadcast(created);
    return reply.code(201).send(view(created, "CUSTOMER"));
  });

  app.post("/roadside/:id/quote/accept", customer, async (request) => {
    const { id } = request.params as { id: string };
    const r = await load(id, request.user);
    // The provider agreed to do the job by quoting it, so accepting the quote is enough to dispatch.
    await move(prisma, r, ["QUOTED"], "ACCEPTED", { priceEgp: r.quoteEgp, acceptedAt: new Date() });
    await toPartner(r, "Quote accepted. Assign a driver.", "وافق العميل على السعر. عيّن سائقًا.", { isAction: true });
    broadcast(r);
    return view(await load(id, request.user), "CUSTOMER");
  });

  // ---------- Shared ----------

  app.get("/roadside", { preHandler: [authenticate] }, async (request) => {
    const { accountType, customerId, partnerId } = request.user;
    const items = await prisma.roadsideRequest.findMany({
      where: accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId } : {},
      include,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { items: items.map((r) => view(r, accountType)) };
  });

  app.get("/roadside/:id", { preHandler: [authenticate] }, async (request) => {
    const { id } = request.params as { id: string };
    return view(await load(id, request.user), request.user.accountType);
  });

  app.post("/roadside/:id/cancel", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const r = await load(id, request.user);
    const byAdmin = request.user.accountType === "ADMIN";
    await move(prisma, r, byAdmin ? OPEN : OPEN.filter((s) => s !== "ARRIVED"), "CANCELLED", { driverTokenHash: null });
    await recordAuditLog({
      actorId: request.user.userId,
      action: "ROADSIDE_CANCELLED",
      entityType: "RoadsideRequest",
      entityId: id,
      beforeData: { status: r.status },
    });
    await toPartner(r, "Roadside request cancelled", "تم إلغاء طلب الطريق");
    if (byAdmin) await toCustomer(r, "Roadside request cancelled", "تم إلغاء طلب المساعدة");
    broadcast(r);
    return view(await load(id, request.user), request.user.accountType);
  });

  // ---------- Provider ----------

  const eta = z.number().int().min(1).max(600).optional();

  app.post("/roadside/:id/quote", partner, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({ amountEgp: z.number().positive().max(500_000), note: z.string().trim().max(300).optional(), etaMinutes: eta })
      .parse(request.body);
    const r = await load(id, request.user);
    await move(prisma, r, ["QUOTE_REQUESTED", "QUOTED"], "QUOTED", {
      quoteEgp: body.amountEgp,
      quoteNote: body.note,
      etaMinutes: body.etaMinutes,
    });
    const amount = body.amountEgp.toLocaleString("en");
    await toCustomer(r, `Quote received: EGP ${amount}`, `وصل عرض السعر: ${amount} جنيه`, { isAction: true });
    broadcast(r);
    return view(await load(id, request.user), "PARTNER");
  });

  app.post("/roadside/:id/accept", partner, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ etaMinutes: eta }).parse(request.body ?? {});
    const r = await load(id, request.user);
    await move(prisma, r, ["SUBMITTED"], "ACCEPTED", { acceptedAt: new Date(), etaMinutes: body.etaMinutes });
    await toCustomer(r, "Provider accepted your request", "قبل مقدم الخدمة طلبك");
    broadcast(r);
    return view(await load(id, request.user), "PARTNER");
  });

  app.post("/roadside/:id/decline", partner, async (request) => {
    const { id } = request.params as { id: string };
    const r = await load(id, request.user);
    await move(prisma, r, ["QUOTE_REQUESTED", "QUOTED", "SUBMITTED"], "REJECTED");
    await toCustomer(r, "Provider is not available", "مقدم الخدمة غير متاح");
    broadcast(r);
    return view(await load(id, request.user), "PARTNER");
  });

  /** Returns the job link once. Only its hash is stored; assigning again revokes the previous link. */
  app.post("/roadside/:id/assign", partner, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        driverName: z.string().trim().min(2).max(80),
        driverPhone: z.string().trim().regex(/^\+?[0-9 ]{8,16}$/, "Enter a valid phone number"),
        unitPlate: z.string().trim().max(30).optional(),
        etaMinutes: eta,
      })
      .parse(request.body);
    const r = await load(id, request.user);
    const token = generateSecureToken(24);
    const first = r.status === "ACCEPTED";
    await move(prisma, r, ["ACCEPTED", ...WITH_DRIVER], first ? "ASSIGNED" : r.status, {
      ...body,
      driverTokenHash: sha256(token),
      driverTokenExpiresAt: new Date(Date.now() + DRIVER_LINK_HOURS * 3_600_000),
      driverLatitude: null,
      driverLongitude: null,
    });
    if (first) await toCustomer(r, "Driver assigned", "تم تعيين السائق");
    broadcast(r);
    return {
      request: view(await load(id, request.user), "PARTNER"),
      driverToken: token,
      expiresInHours: DRIVER_LINK_HOURS,
    };
  });

  app.post("/roadside/:id/complete", partner, async (request) => {
    const { id } = request.params as { id: string };
    const body = completionSchema.parse(request.body);
    assertOwnUpload(body.invoicePath, request.user.userId);
    await complete(await load(id, request.user), body, request.user.userId);
    return view(await load(id, request.user), "PARTNER");
  });

  // ---------- Driver link ----------

  app.get("/driver/job", async (request) => driverView(await driverJob(request)));

  app.post("/driver/job/status", async (request) => {
    const body = z.object({ status: z.enum(["ON_THE_WAY", "ARRIVED", "COMPLETED"]) }).parse(request.body);
    const r = await driverJob(request);
    if (body.status === "COMPLETED") {
      await complete(r, { finalAmountEgp: r.priceEgp ?? 0 }, r.partner.userId);
      return { status: "COMPLETED" };
    }
    if (body.status === "ON_THE_WAY") {
      await move(prisma, r, ["ASSIGNED"], "ON_THE_WAY", { onTheWayAt: new Date() });
      await toCustomer(r, "Help is on the way", "المساعدة في الطريق إليك");
    } else {
      await move(prisma, r, ["ON_THE_WAY"], "ARRIVED", { arrivedAt: new Date(), driverLatitude: null, driverLongitude: null });
      await toCustomer(r, "Your provider has arrived", "وصل مقدم الخدمة");
    }
    broadcast(r);
    return driverView(await driverJob(request));
  });

  app.post("/driver/job/location", async (request) => {
    const body = z.object({ latitude, longitude }).parse(request.body);
    const r = await driverJob(request);
    if (r.status !== "ON_THE_WAY") return { success: false };
    await prisma.roadsideRequest.update({
      where: { id: r.id },
      data: { driverLatitude: body.latitude, driverLongitude: body.longitude, driverLocationAt: new Date() },
    });
    broadcast(r);
    return { success: true };
  });

  // ---------- Accident First Step: a private record, not a claim ----------

  app.post("/accidents", customer, async (request, reply) => {
    const { photos, ...body } = z
      .object({
        vehicleId: z.string(),
        occurredAt: z.coerce.date(),
        latitude: latitude.optional(),
        longitude: longitude.optional(),
        addressText: z.string().trim().max(300).optional(),
        notes: z.string().trim().max(2000).optional(),
        otherParty: z.string().trim().max(500).optional(),
        photos: z.array(z.string()).max(12).default([]),
      })
      .parse(request.body);
    await ownedVehicle(request.user.customerId, body.vehicleId);
    photos.forEach((p) => assertOwnUpload(p, request.user.userId));
    const report = await prisma.accidentReport.create({
      data: { ...body, reference: reference("AC"), customerId: request.user.customerId!, photosJson: JSON.stringify(photos) },
    });
    return reply.code(201).send({ id: report.id, reference: report.reference });
  });

  app.get("/accidents", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request) => {
    const reports = await prisma.accidentReport.findMany({
      where: request.user.accountType === "CUSTOMER" ? { customerId: request.user.customerId } : {},
      include: {
        vehicle: { select: { sterzoId: true, make: true, model: true, year: true } },
        customer: { include: { user: { select: { name: true, phone: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return {
      items: reports.map(({ photosJson, customer: c, ...r }) => ({
        ...r,
        customer: c.user,
        photos: (JSON.parse(photosJson) as string[]).map(fileUrl),
      })),
    };
  });
}
