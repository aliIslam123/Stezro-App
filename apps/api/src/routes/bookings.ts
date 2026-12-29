import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog, resolveActions, type NotificationInput } from "../lib/audit.js";
import { applyCompletion, completionSchema } from "../lib/completion.js";
import { fail, forbidden, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { realtimeHub } from "../lib/realtime.js";
import { reference } from "../lib/reference.js";
import { ownedVehicle, syncPulse } from "../lib/ownership.js";
import { bookingStart, syncBookingReminders } from "../lib/schedule.js";
import { cairoNow, ensureSlots, hhmm, isoDate, releaseSlot, reserveSlot } from "../lib/slots.js";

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
  workQuotes: { orderBy: { version: "desc" as const } },
  slot: { select: { endTime: true } },
  statusHistory: { orderBy: { createdAt: "desc" as const } },
} satisfies Prisma.BookingInclude;

type FullBooking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

/** An unanswered quote past its date can no longer be approved. */
const quoteStatus = (q: { status: string; expiresAt: Date }) => (q.status === "PENDING" && q.expiresAt < new Date() ? "EXPIRED" : q.status);

const CLOSED = ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW"];

function view(b: FullBooking, role: string) {
  const { partner, slot, customer, workQuotes, ...rest } = b;
  return {
    ...rest,
    startsAt: bookingStart(b),
    workQuotes: workQuotes.map(({ photoPath, consentNote, respondedById: _by, ...q }) => ({
      ...q,
      status: quoteStatus(q),
      photoUrl: fileUrl(photoPath),
      consentNote: role === "ADMIN" ? consentNote : null,
    })),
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

/** 120 minutes reads as "2 hours", "ساعتين". */
function delayWords(minutes: number): [string, string] {
  const [size, en, one, two, few, many] =
    minutes >= 1440 ? [1440, "day", "يوم", "يومين", "أيام", "يوم"] as const
    : minutes >= 60 ? [60, "hour", "ساعة", "ساعتين", "ساعات", "ساعة"] as const
    : [1, "minute", "دقيقة", "دقيقتين", "دقائق", "دقيقة"] as const;
  const n = Math.round((minutes / size) * 2) / 2;
  const ar = n === 1 ? one : n === 2 ? two : `${n} ${n >= 3 && n <= 10 && Number.isInteger(n) ? few : many}`;
  return [`${n} ${en}${n === 1 ? "" : "s"}`, ar];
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

const toCustomer = (b: FullBooking, title: string, titleAr: string, body?: string, bodyAr?: string, extra: Partial<NotificationInput> = {}) =>
  createNotification({
    vehicleId: b.vehicleId,
    userId: b.customer.user.id,
    type: "BOOKING_UPDATED",
    title,
    titleAr,
    body: body ?? `${b.service.name} with ${b.partner.businessName}.`,
    bodyAr: bodyAr ?? `${b.service.nameAr ?? b.service.name} لدى ${b.partner.businessNameAr ?? b.partner.businessName}.`,
    deepLink: `/bookings/${b.id}`,
    referenceId: b.id,
    ...extra,
  });

const toPartner = (b: FullBooking, title: string, titleAr: string, extra: Partial<NotificationInput> = {}) =>
  createNotification({
    userId: b.partner.userId,
    type: "BOOKING_UPDATED",
    title,
    titleAr,
    body: `${b.reference} · ${b.service.name} · ${b.vehicle.make} ${b.vehicle.model}`,
    bodyAr: `${b.reference} · ${b.service.nameAr ?? b.service.name} · ${b.vehicle.make} ${b.vehicle.model}`,
    deepLink: `/requests?id=${b.id}`,
    referenceId: b.id,
    ...extra,
  });

const egp = (n: number) => n.toLocaleString("en");

/** The immediate confirmation. Reminders follow later from the schedule. */
function tellConfirmed(b: FullBooking) {
  const when = `${b.preferredDate} ${b.preferredTime}`;
  return toCustomer(b, ...STATUS_COPY.CONFIRMED, `${when} · ${b.service.name}, ${b.partner.businessName}.`, `${when} · ${b.service.nameAr ?? b.service.name}، ${b.partner.businessNameAr ?? b.partner.businessName}.`);
}

/** Sterzo may act for a customer or partner by phone, but never without writing down why. */
function coordinationNote(role: string, note?: string) {
  if (role === "ADMIN" && !note) fail(400, "NOTE_REQUIRED", "Write how this was agreed", "اكتب كيف تم الاتفاق على ذلك");
}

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
          preparation: offer!.preparation,
          expectedMinutes: offer!.durationMinutes,
          maintenanceEventId: body.maintenanceEventId,
        },
      });
      await tx.bookingStatusHistory.create({ data: { bookingId: created.id, newStatus: created.status, actorId: request.user.userId } });
      return created.id;
    });

    const booking = await prisma.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
    await toPartner(booking, instant ? "New confirmed booking" : "New service request", instant ? "حجز مؤكد جديد" : "طلب خدمة جديد", { isAction: !instant });
    if (instant) await tellConfirmed(booking);
    await syncBookingReminders(id);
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

    if (body.status === "NO_SHOW" && (bookingStart(b)?.getTime() ?? 0) > Date.now()) {
      fail(400, "TOO_EARLY", "The appointment time has not come yet", "لم يحن وقت الموعد بعد");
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
    await syncBookingReminders(id);
    // An extra-work question stays open while the job moves on.
    const waiting = !CLOSED.includes(body.status) && b.workQuotes.some((q) => quoteStatus(q) === "PENDING");
    await resolveActions(id, waiting ? b.partner.userId : undefined);
    if (role === "CUSTOMER") await toPartner(b, title, titleAr);
    else if (body.status === "CONFIRMED") await tellConfirmed(await loadBooking(id, request.user));
    else await toCustomer(b, title, titleAr, body.reason, body.reason);
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), role);
  });

  app.post("/bookings/:id/propose", { preHandler: [requireRole("PARTNER", "ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        date: z.string().regex(isoDate),
        startTime: z.string().regex(hhmm),
        endTime: z.string().regex(hhmm).optional(),
        priceEgp: z.number().positive().max(5_000_000),
        note: z.string().trim().max(500).optional(),
        preparation: z.string().trim().max(300).optional(),
        expectedMinutes: z.number().int().min(5).max(43_200).optional(),
      })
      .parse(request.body);
    const role = request.user.accountType;
    coordinationNote(role, body.note);
    const b = await loadBooking(id, request.user);
    // Moving a confirmed appointment changes its time only. A new price has its own approval.
    const price = b.status === "CONFIRMED" ? b.priceEgp : body.priceEgp;
    if (!["PENDING_PARTNER_CONFIRMATION", "PROPOSED", "RESCHEDULE_REQUESTED", "CONFIRMED"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This request is no longer open for a proposal", "لا يمكن اقتراح موعد لهذا الطلب الآن");
    }
    if (`${body.date}T${body.startTime}` < cairoNow()) fail(400, "PAST_DATE", "Choose a future date", "اختر تاريخًا قادمًا");
    await prisma.$transaction((tx) =>
      move(tx, b, "PROPOSED", request.user.userId, {
        suggestedDate: body.date,
        suggestedTime: body.startTime,
        suggestedEndTime: body.endTime ?? null,
        proposedPriceEgp: price,
        proposalNote: body.note ?? null,
        ...(body.preparation ? { preparation: body.preparation } : {}),
        ...(body.expectedMinutes ? { expectedMinutes: body.expectedMinutes } : {}),
      })
    );
    await syncBookingReminders(id);
    await resolveActions(id);
    await recordAuditLog({ actorId: request.user.userId, action: "BOOKING_PROPOSED", entityType: "Booking", entityId: id, beforeData: { status: b.status }, afterData: body });
    const amount = price === null ? "" : ` · EGP ${egp(price)}`;
    const amountAr = price === null ? "" : ` · ${egp(price)} جنيه`;
    const [title, titleAr] = b.status === "CONFIRMED" ? ["The workshop asks for another time", "المركز يطلب موعدًا آخر"] : STATUS_COPY.PROPOSED;
    await toCustomer(b, title, titleAr, `${body.date} ${body.startTime}${amount}`, `${body.date} ${body.startTime}${amountAr}`, { isAction: true });
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), role);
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
    const confirmed = await loadBooking(id, request.user);
    await toPartner(b, "Proposal accepted", "وافق العميل على الموعد");
    await tellConfirmed(confirmed);
    await syncBookingReminders(id);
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
    const moved = await loadBooking(id, request.user);
    if (moved.status === "CONFIRMED") {
      await toPartner(moved, "Customer moved the appointment", "العميل غيّر الموعد");
      await tellConfirmed(moved);
    } else {
      await resolveActions(id);
      await toPartner(b, "Customer asked for another time", "العميل طلب موعدًا آخر", { isAction: true });
    }
    await syncBookingReminders(id);
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "CUSTOMER");
  });

  // ---------- Extra work: a new price always needs the customer's approval ----------

  app.post("/bookings/:id/work-quotes", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        reason: z.string().trim().min(5).max(500),
        additionalEgp: z.number().positive().max(5_000_000),
        photoPath: z.string().optional(),
        validHours: z.number().int().min(1).max(336).default(48),
      })
      .parse(request.body);
    assertOwnUpload(body.photoPath, request.user.userId);
    const b = await loadBooking(id, request.user);
    if (!["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "Send the price with your proposal instead", "أرسل السعر مع اقتراح الموعد");
    }
    const original = b.priceEgp ?? 0;
    const quote = await prisma.$transaction(async (tx) => {
      await tx.workQuote.updateMany({ where: { bookingId: id, status: "PENDING" }, data: { status: "SUPERSEDED" } });
      return tx.workQuote.create({
        data: {
          bookingId: id,
          version: (b.workQuotes[0]?.version ?? 0) + 1,
          reason: body.reason,
          originalEgp: original,
          additionalEgp: body.additionalEgp,
          totalEgp: original + body.additionalEgp,
          photoPath: body.photoPath,
          expiresAt: new Date(Date.now() + body.validHours * 3_600_000),
        },
      });
    });
    await recordAuditLog({ actorId: request.user.userId, action: "EXTRA_WORK_SENT", entityType: "Booking", entityId: id, afterData: quote });
    await toCustomer(
      b,
      "Extra work needs your approval",
      "شغل إضافي يحتاج موافقتك",
      `${b.partner.businessName}: ${body.reason} +EGP ${egp(body.additionalEgp)}, total EGP ${egp(quote.totalEgp)}.`,
      `${b.partner.businessNameAr ?? b.partner.businessName}: ${body.reason} +${egp(body.additionalEgp)} جنيه، الإجمالي ${egp(quote.totalEgp)} جنيه.`,
      { isAction: true }
    );
    broadcast(b, "booking.updated");
    return reply.code(201).send(view(await loadBooking(id, request.user), "PARTNER"));
  });

  app.post("/bookings/:id/work-quotes/:quoteId/withdraw", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id, quoteId } = request.params as { id: string; quoteId: string };
    const b = await loadBooking(id, request.user);
    const done = await prisma.workQuote.updateMany({ where: { id: quoteId, bookingId: id, status: "PENDING" }, data: { status: "WITHDRAWN" } });
    if (done.count === 0) fail(409, "STATE_CHANGED", "This quote was already answered", "تم الرد على هذا العرض بالفعل");
    await resolveActions(id, b.customer.user.id);
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), "PARTNER");
  });

  /** The customer answers in the app. Sterzo may record an answer given by phone, with a note saying how. */
  app.post("/bookings/:id/work-quotes/:quoteId/respond", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request) => {
    const { id, quoteId } = request.params as { id: string; quoteId: string };
    const body = z.object({ approve: z.boolean(), consentNote: z.string().trim().max(500).optional() }).parse(request.body);
    const role = request.user.accountType;
    coordinationNote(role, body.consentNote);
    const b = await loadBooking(id, request.user);
    if (CLOSED.includes(b.status)) fail(409, "STATE_CHANGED", "This job has ended", "انتهت هذه المهمة");
    const quote = b.workQuotes.find((q) => q.id === quoteId) ?? notFound("Quote");
    await prisma.$transaction(async (tx) => {
      const done = await tx.workQuote.updateMany({
        where: { id: quoteId, status: "PENDING", expiresAt: { gt: new Date() } },
        data: {
          status: body.approve ? "APPROVED" : "DECLINED",
          respondedAt: new Date(),
          respondedById: request.user.userId,
          consentNote: role === "ADMIN" ? body.consentNote : null,
        },
      });
      if (done.count === 0) fail(409, "QUOTE_CLOSED", "This quote has expired or was replaced", "انتهت صلاحية هذا العرض أو تم استبداله");
      if (body.approve) await tx.booking.update({ where: { id }, data: { priceEgp: quote.totalEgp } });
    });
    await resolveActions(id, b.customer.user.id);
    await recordAuditLog({
      actorId: request.user.userId,
      action: body.approve ? "EXTRA_WORK_APPROVED" : "EXTRA_WORK_DECLINED",
      entityType: "Booking",
      entityId: id,
      beforeData: { priceEgp: b.priceEgp },
      afterData: { version: quote.version, totalEgp: quote.totalEgp, consentNote: body.consentNote },
    });
    await toPartner(b, body.approve ? "Extra work approved" : "Extra work declined", body.approve ? "وافق العميل على الشغل الإضافي" : "رفض العميل الشغل الإضافي");
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), role);
  });

  /** A delay the partner states. Nothing here is estimated by the system. */
  app.post("/bookings/:id/delay", { preHandler: [requireRole("PARTNER", "ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ minutes: z.number().int().min(5).max(20_160), note: z.string().trim().min(3).max(300) }).parse(request.body);
    const b = await loadBooking(id, request.user);
    if (!["CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(b.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This step is not available for the booking now", "هذه الخطوة غير متاحة للحجز الآن");
    }
    await prisma.booking.update({ where: { id }, data: { delayMinutes: body.minutes, delayNote: body.note, delayedAt: new Date() } });
    const [en, ar] = delayWords(body.minutes);
    await toCustomer(
      b,
      `Delay of about ${en}`,
      `تأخير حوالي ${ar}`,
      `${b.partner.businessName}: ${body.note}`,
      `${b.partner.businessNameAr ?? b.partner.businessName}: ${body.note}`,
      { priority: 2 }
    );
    await recordAuditLog({ actorId: request.user.userId, action: "BOOKING_DELAYED", entityType: "Booking", entityId: id, afterData: body });
    broadcast(b, "booking.updated");
    return view(await loadBooking(id, request.user), request.user.accountType);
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
      // Work the customer never approved ends with the job.
      await tx.workQuote.updateMany({ where: { bookingId: id, status: "PENDING" }, data: { status: "WITHDRAWN" } });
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
    await syncBookingReminders(id);
    await syncPulse(b.vehicleId);
    await recordAuditLog({ actorId: request.user.userId, action: "BOOKING_COMPLETED", entityType: "Booking", entityId: id, afterData: body });
    await toCustomer(b, ...STATUS_COPY.COMPLETED);
    broadcast(b, "booking.updated");
    realtimeHub.publish({ type: "logbook.updated", targetRoles: ["ADMIN"], payload: { vehicleId: b.vehicleId } });
    return view(await loadBooking(id, request.user), "PARTNER");
  });
}
