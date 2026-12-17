import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { applyCompletion, completionSchema } from "../lib/completion.js";
import { fail, forbidden, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { realtimeHub } from "../lib/realtime.js";
import { reference } from "../lib/reference.js";
import { ownedVehicle, syncPulse } from "../lib/ownership.js";
import { cairoNow, cairoToday, ensureSlots, hhmm, isoDate, releaseSlot, reserveSlot } from "../lib/slots.js";

/** Simple status moves. Proposing, accepting and completing have their own endpoints. */
const TRANSITIONS: Record<string, Record<string, string[]>> = {
  CUSTOMER: {
    PENDING_PARTNER_CONFIRMATION: ["CANCELLED"],
    PROPOSED: ["CANCELLED"],
    CONFIRMED: ["CANCELLED"],
    RESCHEDULE_REQUESTED: ["CANCELLED"],
  },
  PARTNER: {
    PENDING_PARTNER_CONFIRMATION: ["CONFIRMED", "REJECTED"],
    PROPOSED: ["REJECTED"],
    RESCHEDULE_REQUESTED: ["CONFIRMED", "REJECTED"],
    CONFIRMED: ["CHECKED_IN", "IN_PROGRESS", "CANCELLED", "NO_SHOW"],
    CHECKED_IN: ["IN_PROGRESS"],
  },
  ADMIN: {
    PENDING_PARTNER_CONFIRMATION: ["CONFIRMED", "REJECTED", "CANCELLED"],
    PROPOSED: ["CANCELLED"],
    RESCHEDULE_REQUESTED: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
    CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
    IN_PROGRESS: ["CANCELLED"],
  },
};

const STATUS_COPY: Record<string, [string, string]> = {
  CONFIRMED: ["Appointment confirmed", "تم تأكيد الموعد"],
  REJECTED: ["Request declined", "تم الاعتذار عن الطلب"],
  CANCELLED: ["Booking cancelled", "تم إلغاء الحجز"],
  CHECKED_IN: ["Vehicle checked in", "تم استلام السيارة"],
  IN_PROGRESS: ["Work in progress", "العمل جارٍ على السيارة"],
  COMPLETED: ["Service completed", "اكتملت الخدمة"],
  NO_SHOW: ["Missed appointment", "لم يتم الحضور في الموعد"],
  PROPOSED: ["Appointment proposed", "تم اقتراح موعد"],
};

const bookingInclude = {
  customer: { include: { user: { select: { id: true, name: true, phone: true } } } },
  vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true, plateNumber: true, mileage: true } },
  partner: { select: { id: true, userId: true, businessName: true, businessNameAr: true, phone: true, coverPath: true } },
  branch: true,
  service: true,
  quotation: true,
  slot: { select: { endTime: true } },
  statusHistory: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.BookingInclude;

type FullBooking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

const CLOSED = ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW"];

function view(b: FullBooking, role: string) {
  const { partner, slot, customer, ...rest } = b;
  return {
    ...rest,
    endTime: slot?.endTime ?? null,
    partner: {
      id: partner.id,
      businessName: partner.businessName,
      businessNameAr: partner.businessNameAr,
      phone: partner.phone,
      coverUrl: fileUrl(partner.coverPath),
    },
    customer: {
      id: customer.id,
      name: customer.user.name,
      // A partner needs the phone for the job, not forever after it.
      phone: role === "PARTNER" && CLOSED.includes(b.status) ? null : customer.user.phone,
    },
  };
}

async function loadBooking(id: string, user: { accountType: string; customerId?: string; partnerId?: string }) {
  const booking = (await prisma.booking.findUnique({ where: { id }, include: bookingInclude })) ?? notFound("Booking");
  if (user.accountType === "CUSTOMER" && booking.customerId !== user.customerId) forbidden();
  if (user.accountType === "PARTNER" && booking.partnerId !== user.partnerId) forbidden();
  return booking;
}

function broadcast(b: { id: string; partnerId: string; customer: { user: { id: string } } }, type: "booking.created" | "booking.updated") {
  const payload = { bookingId: b.id };
  realtimeHub.publish({ type, targetPartnerId: b.partnerId, targetRoles: ["ADMIN", "PARTNER"], payload });
  realtimeHub.publish({ type, targetUserIds: [b.customer.user.id], payload });
}

const toCustomer = (b: FullBooking, title: string, titleAr: string, body?: string, bodyAr?: string) =>
  createNotification({
    userId: b.customer.user.id,
    type: "BOOKING_UPDATED",
    title,
    titleAr,
    body: body ?? `${b.service.name} with ${b.partner.businessName}.`,
    bodyAr: bodyAr ?? `${b.service.nameAr ?? b.service.name} لدى ${b.partner.businessNameAr ?? b.partner.businessName}.`,
    deepLink: `/bookings/${b.id}`,
    referenceId: b.id,
  });

const toPartner = (b: FullBooking, title: string, titleAr: string) =>
  createNotification({
    userId: b.partner.userId,
    type: "BOOKING_UPDATED",
    title,
    titleAr,
    body: `${b.reference} · ${b.service.name} · ${b.vehicle.make} ${b.vehicle.model}`,
    bodyAr: `${b.reference} · ${b.service.nameAr ?? b.service.name} · ${b.vehicle.make} ${b.vehicle.model}`,
    deepLink: `/requests?id=${b.id}`,
    referenceId: b.id,
  });

/** Moves a booking only if nobody else moved it first, and writes the history line. */
async function move(
  db: Prisma.TransactionClient,
  b: { id: string; status: string },
  to: string,
  actorId: string,
  data: Prisma.BookingUncheckedUpdateManyInput = {},
  reason?: string
) {
  const moved = await db.booking.updateMany({ where: { id: b.id, status: b.status }, data: { ...data, status: to } });
  if (moved.count === 0) {
    fail(409, "STATE_CHANGED", "This booking was just updated. Refresh and try again.", "تم تحديث هذا الحجز للتو. حدّث الصفحة وحاول مرة أخرى.");
  }
  await db.bookingStatusHistory.create({
    data: { bookingId: b.id, oldStatus: b.status, newStatus: to, actorId, reason },
  });
}

export function offerFits(compatibleMakes: string, make: string): boolean {
  const makes = compatibleMakes.split(",").map((m) => m.trim().toLowerCase()).filter(Boolean);
  return makes.length === 0 || makes.includes(make.toLowerCase());
}

export async function bookingRoutes(app: FastifyInstance) {
  // ---------- Discovery ----------

  app.get("/services", { preHandler: [authenticate] }, async (request) => {
    const { category } = request.query as { category?: string };
    const items = await prisma.serviceCatalog.findMany({
      where: { activeStatus: true, ...(category ? { category } : {}) },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
    });
    return { items };
  });

  /** Partners that really offer this service for this vehicle, with their own price and next free time. */
  app.get("/access/offers", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const q = z.object({ serviceId: z.string(), vehicleId: z.string() }).parse(request.query);
    const vehicle = await ownedVehicle(request.user.customerId, q.vehicleId);
    const offers = await prisma.partnerService.findMany({
      where: { serviceId: q.serviceId, activeStatus: true, partner: { status: "ACTIVE" } },
      include: { partner: { include: { branches: { where: { status: "ACTIVE" } } } }, branch: true },
    });
    const now = cairoNow();
    const items = [];
    for (const offer of offers) {
      if (!offerFits(offer.compatibleMakes, vehicle.make)) continue;
      const branch = offer.branch ?? offer.partner.branches[0];
      if (!branch) continue;
      await ensureSlots(branch.id);
      const free = await prisma.bookingSlot.findMany({
        where: { branchId: branch.id, status: "AVAILABLE", slotDate: { gte: now.slice(0, 10) } },
        orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
        take: 20,
      });
      const next = free.find((s) => `${s.slotDate}T${s.startTime}` >= now && s.reservedCount < s.capacity);
      const instant = offer.instantBooking && offer.priceModel === "FIXED" && offer.priceEgp !== null && Boolean(next);
      items.push({
        id: offer.id,
        partner: {
          id: offer.partner.id,
          businessName: offer.partner.businessName,
          businessNameAr: offer.partner.businessNameAr,
          isSterzoSelect: offer.partner.isSterzoSelect,
          coverUrl: fileUrl(offer.partner.coverPath),
        },
        branch: { id: branch.id, name: branch.name, nameAr: branch.nameAr, city: branch.city, address: branch.address },
        instant,
        priceEgp: offer.priceModel === "FIXED" ? offer.priceEgp : null,
        notes: offer.notes,
        nextSlot: instant && next ? { date: next.slotDate, time: next.startTime } : null,
      });
    }
    items.sort((a, b) => Number(b.instant) - Number(a.instant) || (a.priceEgp ?? Infinity) - (b.priceEgp ?? Infinity));
    return { items };
  });

  app.get("/partners", { preHandler: [authenticate] }, async (request) => {
    const { category, q } = request.query as { category?: string; q?: string };
    const partners = await prisma.partner.findMany({
      where: {
        status: "ACTIVE",
        ...(category ? { OR: [{ category }, { partnerServices: { some: { activeStatus: true, service: { category } } } }] } : {}),
        ...(q ? { businessName: { contains: q, mode: "insensitive" } } : {}),
      },
      omit: { commissionPct: true, userId: true },
      include: {
        branches: { where: { status: "ACTIVE" } },
        partnerServices: { where: { activeStatus: true }, include: { service: true } },
        _count: { select: { products: { where: { activeStatus: true } } } },
      },
      orderBy: [{ isSterzoSelect: "desc" }, { businessName: "asc" }],
    });
    return { items: partners.map(({ coverPath, ...p }) => ({ ...p, coverUrl: fileUrl(coverPath) })) };
  });

  app.get("/availability/slots", { preHandler: [authenticate] }, async (request) => {
    const q = z.object({ branchId: z.string(), from: z.string().regex(isoDate).optional(), days: z.coerce.number().int().min(1).max(31).default(14) }).parse(request.query);
    await ensureSlots(q.branchId);
    const now = cairoNow();
    const from = q.from && q.from > now.slice(0, 10) ? q.from : now.slice(0, 10);
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + q.days * 86_400_000).toISOString().slice(0, 10);
    const slots = await prisma.bookingSlot.findMany({
      where: { branchId: q.branchId, slotDate: { gte: from, lt: to }, status: "AVAILABLE" },
      orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
    });
    return {
      items: slots
        .filter((s) => s.reservedCount < s.capacity && `${s.slotDate}T${s.startTime}` >= now)
        .map((s) => ({ id: s.id, date: s.slotDate, startTime: s.startTime, endTime: s.endTime })),
    };
  });

  // ---------- Create ----------

  app.post("/bookings", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const customerId = request.user.customerId!;
    const body = z
      .object({
        vehicleId: z.string(),
        partnerId: z.string(),
        branchId: z.string(),
        serviceId: z.string(),
        slotId: z.string().optional(),
        preferredDate: z.string().regex(isoDate).optional(),
        expectedPriceEgp: z.number().optional(),
        notes: z.string().trim().max(500).optional(),
        maintenanceEventId: z.string().optional(),
        idempotencyKey: z.string().min(8).max(80).optional(),
      })
      .parse(request.body);

    if (body.idempotencyKey) {
      const existing = await prisma.booking.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: bookingInclude });
      if (existing && existing.customerId === customerId) return view(existing, "CUSTOMER");
    }

    const vehicle = await ownedVehicle(customerId, body.vehicleId);
    const offer = await prisma.partnerService.findFirst({
      where: {
        partnerId: body.partnerId,
        serviceId: body.serviceId,
        activeStatus: true,
        partner: { status: "ACTIVE" },
        OR: [{ branchId: body.branchId }, { branchId: null }],
      },
    });
    const branch = await prisma.partnerBranch.findFirst({ where: { id: body.branchId, partnerId: body.partnerId, status: "ACTIVE" } });
    if (!offer || !branch || !offerFits(offer.compatibleMakes, vehicle.make)) {
      fail(404, "OFFER_UNAVAILABLE", "This partner no longer offers the service for your vehicle", "هذا الشريك لم يعد يقدم الخدمة لسيارتك");
    }
    const price = offer!.priceModel === "FIXED" ? offer!.priceEgp : null;
    if (body.expectedPriceEgp !== undefined && price !== body.expectedPriceEgp) {
      fail(409, "PRICE_CHANGED", "The partner updated this price. Review it and confirm again.", "قام الشريك بتحديث السعر. راجعه وأكد مرة أخرى.");
    }
    const instant = Boolean(body.slotId) && offer!.instantBooking && price !== null;

    const id = await prisma.$transaction(async (tx) => {
      const slot = body.slotId ? await reserveSlot(tx, body.slotId, { partnerId: body.partnerId, branchId: body.branchId }) : null;
      const created = await tx.booking.create({
        data: {
          reference: reference("BK"),
          idempotencyKey: body.idempotencyKey,
          customerId,
          vehicleId: vehicle.id,
          partnerId: body.partnerId,
          branchId: body.branchId,
          serviceId: body.serviceId,
          slotId: slot?.id,
          mode: instant ? "INSTANT" : "REQUEST",
          status: instant ? "CONFIRMED" : "PENDING_PARTNER_CONFIRMATION",
          preferredDate: slot?.slotDate ?? body.preferredDate ?? "",
          preferredTime: slot?.startTime ?? "",
          priceEgp: price,
          notes: body.notes,
          maintenanceEventId: body.maintenanceEventId,
        },
      });
      await tx.bookingStatusHistory.create({ data: { bookingId: created.id, newStatus: created.status, actorId: request.user.userId } });
      return created.id;
    });

    const booking = await prisma.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
    await toPartner(booking, instant ? "New confirmed booking" : "New service request", instant ? "حجز مؤكد جديد" : "طلب خدمة جديد");
    broadcast(booking, "booking.created");
    return reply.code(201).send(view(booking, "CUSTOMER"));
  });

  // ---------- Read ----------

  app.get("/bookings", { preHandler: [authenticate] }, async (request) => {
    const { status } = request.query as { status?: string };
    const { accountType, customerId, partnerId } = request.user;
    const bookings = await prisma.booking.findMany({
      where: {
        ...(accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId } : {}),
        ...(status ? { status } : {}),
      },
      include: bookingInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { items: bookings.map((b) => view(b, accountType)) };
  });

  app.get("/bookings/:id", { preHandler: [authenticate] }, async (request) => {
    const { id } = request.params as { id: string };
    return view(await loadBooking(id, request.user), request.user.accountType);
  });

  // ---------- Change ----------

  app.patch("/bookings/:id/status", { preHandler: [authenticate] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        status: z.enum(["CONFIRMED", "REJECTED", "CHECKED_IN", "IN_PROGRESS", "CANCELLED", "NO_SHOW"]),
        reason: z.string().trim().max(300).optional(),
      })
      .parse(request.body);
    const b = await loadBooking(id, request.user);
    const role = request.user.accountType;
    if (!(TRANSITIONS[role]?.[b.status] ?? []).includes(body.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This step is not available for the booking now", "هذه الخطوة غير متاحة للحجز الآن");
    }
    if (body.status === "CONFIRMED" && (!b.slotId || b.priceEgp === null)) {
      fail(400, "PROPOSAL_REQUIRED", "Propose a time and price first, then the customer confirms", "اقترح موعدًا وسعرًا أولًا ثم يؤكد العميل");
    }

    await prisma.$transaction(async (tx) => {
      const ends = ["REJECTED", "CANCELLED"].includes(body.status);
      await move(tx, b, body.status, request.user.userId, {
        ...(body.status === "REJECTED" ? { rejectionReason: body.reason } : {}),
        ...(ends ? { slotId: null } : {}),
      }, body.reason);
      if (ends) await releaseSlot(tx, b.slotId);
    });
    await recordAuditLog({
      actorId: request.user.userId,
      action: `BOOKING_${body.status}`,
      entityType: "Booking",
      entityId: id,
      beforeData: { status: b.status },
      afterData: { status: body.status, reason: body.reason },
    });
    const [title, titleAr] = STATUS_COPY[body.status];
    if (role === "CUSTOMER") await toPartner(b, title, titleAr);
    else await toCustomer(b, title, titleAr);
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), role);
  });

  app.post("/bookings/:id/propose", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        date: z.string().regex(isoDate),
        startTime: z.string().regex(hhmm),
        endTime: z.string().regex(hhmm).optional(),
        priceEgp: z.number().positive().max(5_000_000),
        note: z.string().trim().max(500).optional(),
      })
      .parse(request.body);
    const b = await loadBooking(id, request.user);
    if (!["PENDING_PARTNER_CONFIRMATION", "PROPOSED", "RESCHEDULE_REQUESTED"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This request is no longer open for a proposal", "لا يمكن اقتراح موعد لهذا الطلب الآن");
    }
    if (body.date < cairoToday()) fail(400, "PAST_DATE", "Choose a future date", "اختر تاريخًا قادمًا");
    await prisma.$transaction((tx) =>
      move(tx, b, "PROPOSED", request.user.userId, {
        suggestedDate: body.date,
        suggestedTime: body.startTime,
        suggestedEndTime: body.endTime ?? null,
        proposedPriceEgp: body.priceEgp,
        proposalNote: body.note ?? null,
      })
    );
    await toCustomer(b, ...STATUS_COPY.PROPOSED, `${body.date} ${body.startTime} · EGP ${body.priceEgp.toLocaleString("en")}`, `${body.date} ${body.startTime} · ${body.priceEgp.toLocaleString("en")} جنيه`);
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "PARTNER");
  });

  app.post("/bookings/:id/proposal/accept", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const b = await loadBooking(id, request.user);
    if (b.status !== "PROPOSED" || !b.suggestedDate || !b.suggestedTime) {
      fail(409, "NO_PROPOSAL", "There is no proposal to accept", "لا يوجد عرض لقبوله");
    }
    if (`${b.suggestedDate}T${b.suggestedTime}` < cairoNow()) {
      fail(409, "PROPOSAL_EXPIRED", "This time has passed. Ask for another one.", "مر هذا الموعد. اطلب موعدًا آخر.");
    }
    await prisma.$transaction(async (tx) => {
      await releaseSlot(tx, b.slotId);
      const slot = await tx.bookingSlot.findUnique({
        where: { branchId_slotDate_startTime: { branchId: b.branchId, slotDate: b.suggestedDate!, startTime: b.suggestedTime! } },
      });
      // A partner may propose a time outside the published slots; then there is no slot to hold.
      if (slot) await reserveSlot(tx, slot.id, b);
      await move(tx, b, "CONFIRMED", request.user.userId, {
        slotId: slot?.id ?? null,
        preferredDate: b.suggestedDate!,
        preferredTime: b.suggestedTime!,
        priceEgp: b.proposedPriceEgp,
      });
    });
    await toPartner(b, "Proposal accepted", "وافق العميل على الموعد");
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "CUSTOMER");
  });

  /** Move to another published slot, or ask the partner for a different time. */
  app.post("/bookings/:id/reschedule", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({ slotId: z.string().optional(), preferredDate: z.string().regex(isoDate).optional(), note: z.string().trim().max(300).optional() })
      .parse(request.body ?? {});
    const b = await loadBooking(id, request.user);
    if (!["PENDING_PARTNER_CONFIRMATION", "PROPOSED", "CONFIRMED", "RESCHEDULE_REQUESTED"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This booking can no longer be moved", "لا يمكن تغيير موعد هذا الحجز الآن");
    }
    await prisma.$transaction(async (tx) => {
      await releaseSlot(tx, b.slotId);
      if (body.slotId) {
        const slot = await reserveSlot(tx, body.slotId, b);
        await move(tx, b, b.mode === "INSTANT" ? "CONFIRMED" : "PENDING_PARTNER_CONFIRMATION", request.user.userId, {
          slotId: slot.id,
          preferredDate: slot.slotDate,
          preferredTime: slot.startTime,
        });
      } else {
        await move(tx, b, "RESCHEDULE_REQUESTED", request.user.userId, {
          slotId: null,
          preferredDate: body.preferredDate ?? "",
          preferredTime: "",
        }, body.note);
      }
    });
    await toPartner(b, "Customer asked for another time", "العميل طلب موعدًا آخر");
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "CUSTOMER");
  });

  // ---------- Extra work: a new price always needs the customer's approval ----------

  app.post("/bookings/:id/quotation", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ amountEgp: z.number().positive().max(5_000_000), description: z.string().trim().min(3).max(500) }).parse(request.body);
    const b = await loadBooking(id, request.user);
    if (!["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "Send the price with your proposal instead", "أرسل السعر مع اقتراح الموعد");
    }
    const quotation = await prisma.quotation.upsert({
      where: { bookingId: id },
      update: { ...body, status: "PROVIDED" },
      create: { ...body, bookingId: id, partnerId: b.partnerId, status: "PROVIDED" },
    });
    await toCustomer(
      b,
      "Price change needs your approval",
      "تغيير في السعر يحتاج موافقتك",
      `${b.partner.businessName}: EGP ${body.amountEgp.toLocaleString("en")}. ${body.description}`,
      `${b.partner.businessNameAr ?? b.partner.businessName}: ${body.amountEgp.toLocaleString("en")} جنيه. ${body.description}`
    );
    broadcast(b, "booking.updated");
    return quotation;
  });

  app.patch("/bookings/:id/quotation/respond", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ decision: z.enum(["CUSTOMER_APPROVED", "CUSTOMER_REJECTED"]) }).parse(request.body);
    const b = await loadBooking(id, request.user);
    const changed = await prisma.quotation.updateMany({ where: { bookingId: id, status: "PROVIDED" }, data: { status: body.decision } });
    if (changed.count === 0) notFound("Quotation");
    const approved = body.decision === "CUSTOMER_APPROVED";
    if (approved) await prisma.booking.update({ where: { id }, data: { priceEgp: b.quotation!.amountEgp } });
    await toPartner(b, approved ? "New price approved" : "New price declined", approved ? "وافق العميل على السعر الجديد" : "رفض العميل السعر الجديد");
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "CUSTOMER");
  });

  // ---------- Completion ----------

  app.post("/bookings/:id/complete", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = completionSchema.parse(request.body);
    assertOwnUpload(body.invoicePath, request.user.userId);
    const b = await loadBooking(id, request.user);
    if (!["CHECKED_IN", "IN_PROGRESS"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "Start the job before completing it", "ابدأ العمل أولًا قبل إنهائه");
    }
    if (b.priceEgp !== null && body.finalAmountEgp > b.priceEgp) {
      fail(
        409,
        "PRICE_NEEDS_APPROVAL",
        `The customer approved EGP ${b.priceEgp}. Send the new price for approval first.`,
        `العميل وافق على ${b.priceEgp} جنيه. أرسل السعر الجديد للموافقة أولًا.`
      );
    }
    await prisma.$transaction(async (tx) => {
      await move(tx, b, "COMPLETED", request.user.userId, {
        completedAt: new Date(),
        finalAmountEgp: body.finalAmountEgp,
        completionSummary: body.summary,
        serviceStage: "COMPLETED",
      });
      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: b.vehicleId } });
      await applyCompletion(
        tx,
        {
          key: `booking:${b.id}`,
          bookingId: b.id,
          vehicle,
          customerId: b.customerId,
          partner: b.partner,
          service: b.service,
          maintenanceEventId: b.maintenanceEventId,
          actorId: request.user.userId,
        },
        body
      );
    });
    await syncPulse(b.vehicleId);
    await recordAuditLog({ actorId: request.user.userId, action: "BOOKING_COMPLETED", entityType: "Booking", entityId: id, afterData: body });
    await toCustomer(b, ...STATUS_COPY.COMPLETED);
    broadcast(b, "booking.updated");
    realtimeHub.publish({ type: "logbook.updated", targetRoles: ["ADMIN"], payload: { vehicleId: b.vehicleId } });
    return view(await loadBooking(id, request.user), "PARTNER");
  });
}
