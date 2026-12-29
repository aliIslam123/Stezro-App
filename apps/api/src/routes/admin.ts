import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog, resolveActions } from "../lib/audit.js";
import { fail, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { coverageState, eventTiming, recordMileage, syncPulse } from "../lib/ownership.js";
import { dispatch, lastRun, messageAudience, tick, type MessagePayload } from "../lib/schedule.js";
import { getSettings, saveSettings } from "../lib/settings.js";
import { hhmm } from "../lib/slots.js";
import { reference } from "../lib/reference.js";
import { USERNAME_PATTERN } from "./auth.js";

const vehicleLabel = { select: { id: true, sterzoId: true, make: true, model: true, year: true, mileage: true } };
const optionalDate = z.coerce.date().nullable().optional();
const username = z.string().trim().toLowerCase().regex(USERNAME_PATTERN, "Username: 3-32 letters, numbers, dots, dashes or underscores");
const temporaryPassword = z.string().min(8, "Use at least 8 characters").max(128);
const jsonObject = z.record(z.unknown());
const SUPPORT_TITLES: Record<string, [string, string]> = {
  SUPPORT: ["Support request", "طلب دعم"],
  CLOSURE: ["Account closure request", "طلب إغلاق حساب"],
  DELETION: ["Data deletion request", "طلب حذف بيانات"],
  RECOVERY: ["Sign-in recovery request", "طلب استرجاع الدخول"],
  COVERAGE_UPDATE: ["Coverage update request", "طلب تحديث تغطية"],
};

async function assertFree(fields: { username?: string; email?: string; phone?: string }, exceptUserId?: string) {
  const or: Prisma.UserWhereInput[] = [];
  if (fields.username) or.push({ username: fields.username }, { email: fields.username });
  if (fields.email) or.push({ email: fields.email }, { username: fields.email });
  if (fields.phone) or.push({ phone: fields.phone });
  if (or.length === 0) return;
  const taken = await prisma.user.findFirst({ where: { OR: or, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) } });
  if (taken) fail(409, "ACCOUNT_EXISTS", "Username, email or phone is already in use", "اسم المستخدم أو البريد أو الهاتف مستخدم بالفعل");
}

/** The First Chapter counts from a real handover, so it never carries over from an earlier owner. Ends any current ownership, then starts the new one. Records stay with the vehicle. */
async function startOwnership(tx: Prisma.TransactionClient, vehicleId: string, customerId: string, handoverAt?: Date) {
  const current = await tx.vehicleOwnership.findFirst({ where: { vehicleId, ownershipStatus: "ACTIVE" } });
  if (current?.customerId === customerId) {
    fail(409, "ALREADY_OWNER", "This customer already owns the vehicle", "هذا العميل يملك السيارة بالفعل");
  }
  const now = new Date();
  await tx.vehicleOwnership.updateMany({
    where: { vehicleId, ownershipStatus: "ACTIVE" },
    data: { ownershipStatus: "TRANSFERRED", unlinkedAt: now },
  });
  // The previous owner's reminders and waiting messages end here, and the new owner never sees them.
  if (current) await tx.personalReminder.updateMany({ where: { ownershipId: current.id, status: "ACTIVE" }, data: { status: "STOPPED" } });
  await tx.scheduledNotification.updateMany({ where: { vehicleId, status: "QUEUED" }, data: { status: "CANCELLED" } });
  await tx.notification.updateMany({ where: { vehicleId, isAction: true, resolvedAt: null }, data: { resolvedAt: now } });
  await tx.vehicleOwnership.create({ data: { vehicleId, customerId, linkedAt: handoverAt ?? now } });
  await tx.vehicle.update({
    where: { id: vehicleId },
    data: { status: "ACTIVE", listingStatus: "SOLD", signatureHandoverAt: handoverAt ?? null },
  });
}

export async function adminRoutes(app: FastifyInstance) {
  const admin = { preHandler: [requireRole("ADMIN")] };
  const log = (actorId: string, action: string, entityType: string, entityId: string, afterData?: unknown, beforeData?: unknown) =>
    recordAuditLog({ actorId, action, entityType, entityId, afterData, beforeData });

  // ---------- Overview ----------

  app.get("/admin/overview", admin, async (request) => {
    const { staffRole } = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId }, select: { staffRole: true } });
    const articles = await prisma.ownersEditionArticle.findMany({ where: { status: { in: ["REVIEW", "APPROVED"] } }, orderBy: { updatedAt: "asc" }, take: 30 });
    const articleTasks = articles.map((a) => ({
      kind: "ARTICLE", id: a.id, title: a.status === "REVIEW" ? `Review article: ${a.title}` : `Publish article: ${a.title}`,
      titleAr: a.status === "REVIEW" ? `مراجعة مقال: ${a.titleAr ?? a.title}` : `نشر مقال: ${a.titleAr ?? a.title}`, about: "", href: `/content?id=${a.id}`, createdAt: a.updatedAt,
    }));
    if (staffRole === "CONTENT") return { customers: null, vehicles: null, partners: null, openCases: null, openRoadside: null, pendingInvoices: null, tasks: articleTasks };
    const [customers, vehicles, partners, records, mileage, invoices, support, bookings, roadside, products, cases, issues, failed] = await Promise.all([
      prisma.customer.count(),
      prisma.vehicle.count(),
      prisma.partner.count({ where: { status: "ACTIVE" } }),
      prisma.logbookRecord.findMany({
        where: { verificationStatus: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
        include: { vehicle: vehicleLabel },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      prisma.mileageReading.findMany({ where: { status: "CONFLICT" }, include: { vehicle: vehicleLabel }, take: 30 }),
      prisma.invoice.findMany({
        where: { verificationStatus: { in: ["UPLOADED", "PENDING_REVIEW", "UNDER_REVIEW"] } },
        include: { vehicle: vehicleLabel },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      prisma.supportRequest.findMany({ where: { status: "OPEN" }, include: { user: { select: { name: true } } }, take: 30 }),
      prisma.booking.findMany({
        where: {
          status: { in: ["PENDING_PARTNER_CONFIRMATION", "RESCHEDULE_REQUESTED"] },
          createdAt: { lt: new Date(Date.now() - 4 * 3_600_000) },
        },
        include: { vehicle: vehicleLabel, partner: { select: { businessName: true } } },
        take: 30,
      }),
      prisma.roadsideRequest.findMany({
        where: { status: { in: ["QUOTE_REQUESTED", "SUBMITTED", "ACCEPTED", "ASSIGNED", "ON_THE_WAY", "ARRIVED"] } },
        include: { vehicle: vehicleLabel, partner: { select: { businessName: true } } },
        take: 30,
      }),
      prisma.productRequest.findMany({ where: { status: "REQUESTED", partnerId: null }, include: { vehicle: vehicleLabel }, take: 30 }),
      prisma.transactionCase.count({ where: { status: { notIn: ["CLOSED", "HANDED_OVER"] } } }),
      prisma.issueReport.findMany({ where: { status: { in: ["SUBMITTED", "IN_REVIEW"] } }, include: { customer: { include: { user: { select: { name: true } } } } }, orderBy: { createdAt: "asc" }, take: 30 }),
      prisma.scheduledNotification.count({ where: { status: "FAILED" } }),
    ]);
    const task = (kind: string, id: string, title: string, titleAr: string, about: string, href: string, createdAt: Date) => ({
      kind, id, title, titleAr, about, href, createdAt,
    });
    const car = (v: { sterzoId: string; make: string; model: string }) => `${v.sterzoId} · ${v.make} ${v.model}`;
    const tasks = [
      ...(failed ? [task("SCHEDULE", "failed", `${failed} scheduled message${failed === 1 ? "" : "s"} could not be sent`, `${failed} رسالة مجدولة لم تُرسل`, "", "/notifications?tab=scheduled", new Date())] : []),
      ...issues.map((i) => task("ISSUE", i.id, `Issue reported: ${i.jobLabel}`, `بلاغ عن مشكلة: ${i.jobLabelAr ?? i.jobLabel}`, i.customer.user.name, `/access?tab=issues&id=${i.id}`, i.createdAt)),
      ...roadside.map((r) => task("ROADSIDE", r.id, `Roadside in progress · ${r.partner.businessName}`, `مساعدة طريق جارية · ${r.partner.businessName}`, car(r.vehicle), `/access?tab=roadside&id=${r.id}`, r.createdAt)),
      ...support.map((s) => task("SUPPORT", s.id, ...(SUPPORT_TITLES[s.type] ?? SUPPORT_TITLES.SUPPORT), s.user?.name ?? s.username ?? s.reference, `/customers?tab=requests&id=${s.id}`, s.createdAt)),
      ...mileage.map((m) => task("MILEAGE", m.id, `Review mileage ${m.value.toLocaleString("en")} km`, `مراجعة قراءة ${m.value.toLocaleString("en")} كم`, car(m.vehicle), `/logbook?tab=mileage&id=${m.id}`, m.recordedAt)),
      ...records.map((r) => task("RECORD", r.id, `Verify record: ${r.recordType}`, `اعتماد سجل: ${r.recordType}`, car(r.vehicle), `/logbook?id=${r.id}`, r.createdAt)),
      ...invoices.map((i) => task("INVOICE", i.id, `Review invoice ${i.invoiceNumber}`, `مراجعة فاتورة ${i.invoiceNumber}`, car(i.vehicle), `/invoices?id=${i.id}`, i.createdAt)),
      ...products.map((p) => task("PRODUCT", p.id, `Route part request: ${p.itemName}`, `توجيه طلب قطعة: ${p.itemName}`, car(p.vehicle), `/access?tab=products&id=${p.id}`, p.createdAt)),
      ...bookings.map((b) => task("BOOKING", b.id, `Partner has not replied · ${b.partner.businessName}`, `الشريك لم يرد · ${b.partner.businessName}`, car(b.vehicle), `/access?id=${b.id}`, b.createdAt)),
      ...articleTasks,
    ];
    return { customers, vehicles, partners, openCases: cases, openRoadside: roadside.length, pendingInvoices: invoices.length, tasks };
  });

  // ---------- Customers ----------

  app.get("/admin/customers", admin, async (request) => {
    const { q } = request.query as { q?: string };
    const term = q?.trim();
    const like = { contains: term, mode: "insensitive" as const };
    const items = await prisma.customer.findMany({
      where: term ? { user: { OR: [{ name: like }, { username: like }, { phone: like }, { email: like }] } } : undefined,
      include: {
        user: {
          select: { id: true, name: true, username: true, phone: true, email: true, status: true, mustChangePassword: true, lockedUntil: true, createdAt: true },
        },
        ownerships: { where: { ownershipStatus: "ACTIVE" }, include: { vehicle: vehicleLabel } },
        _count: { select: { bookings: true, invoices: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    return { items };
  });

  app.post("/admin/customers", admin, async (request, reply) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        username,
        password: temporaryPassword,
        phone: z.string().trim().min(8).max(20).optional(),
        email: z.string().email().toLowerCase().optional(),
        city: z.string().trim().max(60).optional(),
        vehicleId: z.string().optional(),
      })
      .parse(request.body);
    await assertFree(body);
    const passwordHash = await bcrypt.hash(body.password, 10);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: body.name,
          username: body.username,
          phone: body.phone,
          email: body.email,
          passwordHash,
          mustChangePassword: true,
          accountType: "CUSTOMER",
          customer: { create: { city: body.city } },
        },
        include: { customer: true },
      });
      if (body.vehicleId) await startOwnership(tx, body.vehicleId, created.customer!.id);
      return created;
    });
    await log(request.user.userId, "CUSTOMER_ACCOUNT_CREATED", "User", user.id, { username: user.username, vehicleId: body.vehicleId });
    return reply.code(201).send({
      id: user.id,
      name: user.name,
      username: user.username,
      customerId: user.customer!.id,
      mustChangePassword: user.mustChangePassword,
    });
  });

  app.patch("/admin/users/:userId", admin, async (request) => {
    const { userId } = request.params as { userId: string };
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        phone: z.string().trim().min(8).max(20).optional(),
        email: z.string().email().toLowerCase().optional(),
        status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
      })
      .parse(request.body);
    if (userId === request.user.userId && body.status === "SUSPENDED") {
      fail(400, "CANNOT_SUSPEND_SELF", "You cannot suspend your own account", "لا يمكنك إيقاف حسابك");
    }
    await assertFree(body, userId);
    const user = await prisma.user.update({
      where: { id: userId },
      data: { ...body, ...(body.status === "SUSPENDED" ? { tokenVersion: { increment: 1 } } : {}) },
    });
    await log(request.user.userId, "ACCOUNT_UPDATED", "User", userId, body);
    return { id: user.id, status: user.status };
  });

  app.post("/admin/users/:userId/reset-password", admin, async (request) => {
    const { userId } = request.params as { userId: string };
    const body = z.object({ password: temporaryPassword }).parse(request.body);
    const user = (await prisma.user.findUnique({ where: { id: userId } })) ?? notFound("User");
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await bcrypt.hash(body.password, 10),
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await prisma.supportRequest.updateMany({
      where: { userId, type: "RECOVERY", status: "OPEN" },
      data: { status: "RESOLVED", resolvedAt: new Date() },
    });
    await log(request.user.userId, "PASSWORD_RESET_BY_ADMIN", "User", userId);
    return { success: true, username: user.username, mustChangePassword: true };
  });

  app.get("/admin/support", admin, async () => {
    const items = await prisma.supportRequest.findMany({
      include: { user: { select: { id: true, name: true, phone: true, accountType: true } } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 200,
    });
    return {
      items: items.map((s) => {
        const [message, file] = (s.message ?? "").split("\n[file] ");
        return { ...s, message, fileUrl: fileUrl(file) };
      }),
    };
  });

  app.patch("/admin/support/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ adminNote: z.string().trim().max(1000).optional() }).parse(request.body ?? {});
    const s = await prisma.supportRequest.update({ where: { id }, data: { ...body, status: "RESOLVED", resolvedAt: new Date() } });
    if (s.userId && s.type !== "RECOVERY") {
      await createNotification({
        userId: s.userId,
        type: "SUPPORT_RESOLVED",
        title: "Sterzo answered your request",
        titleAr: "ردت ستيرزو على طلبك",
        body: body.adminNote || s.reference,
        bodyAr: body.adminNote || s.reference,
        deepLink: "/support",
        referenceId: s.id,
      });
    }
    await log(request.user.userId, "SUPPORT_RESOLVED", "SupportRequest", id, body);
    return { success: true };
  });

  // ---------- Vehicles ----------

  app.get("/admin/vehicles", admin, async () => {
    const vehicles = await prisma.vehicle.findMany({
      include: {
        ownerships: { where: { ownershipStatus: "ACTIVE" }, include: { customer: { include: { user: { select: { name: true } } } } } },
        media: { where: { isHero: true }, take: 1 },
      },
      orderBy: { sterzoId: "asc" },
    });
    return {
      items: vehicles.map(({ ownerships, media, ...v }) => ({
        id: v.id, sterzoId: v.sterzoId, vin: v.vin, make: v.make, model: v.model, year: v.year, color: v.color,
        mileage: v.mileage, status: v.status, listingStatus: v.listingStatus, listPriceEgp: v.listPriceEgp,
        owner: ownerships[0] ? { customerId: ownerships[0].customerId, name: ownerships[0].customer.user.name } : null,
        heroUrl: fileUrl(media[0]?.filePath),
      })),
    };
  });

  app.get("/admin/vehicles/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const v =
      (await prisma.vehicle.findUnique({
        where: { id },
        include: {
          media: { orderBy: [{ isHero: "desc" }, { displayOrder: "asc" }] },
          ownerships: { include: { customer: { include: { user: { select: { name: true, phone: true } } } } }, orderBy: { linkedAt: "desc" } },
          coverageItems: { where: { archivedAt: null }, orderBy: { expiryDate: "asc" } },
          maintenanceEvents: { orderBy: { createdAt: "desc" }, take: 50 },
          logbookRecords: { orderBy: { recordDate: "desc" }, take: 50 },
          mileageReadings: { orderBy: { recordedAt: "desc" }, take: 30 },
        },
      })) ?? notFound("Vehicle");
    const parse = (s: string) => JSON.parse(s || "{}");
    return {
      ...v,
      specifications: parse(v.specificationsJson),
      blueprint: parse(v.blueprintJson),
      about: parse(v.aboutJson),
      engineering: parse(v.engineeringJson),
      inspection: parse(v.inspectionJson),
      diagnostic: parse(v.diagnosticBaselineJson),
      media: v.media.map((m) => ({ ...m, url: fileUrl(m.filePath), posterUrl: fileUrl(m.posterPath) })),
      ownerships: v.ownerships.map((o) => ({
        id: o.id, status: o.ownershipStatus, linkedAt: o.linkedAt, unlinkedAt: o.unlinkedAt, customerId: o.customerId, name: o.customer.user.name, phone: o.customer.user.phone,
      })),
      coverageItems: v.coverageItems.map((c) => ({ ...c, state: coverageState(c, v.mileage), documentUrl: fileUrl(c.documentPath) })),
      maintenanceEvents: v.maintenanceEvents.map((e) => ({ ...e, ...eventTiming(e, v.mileage) })),
      logbookRecords: v.logbookRecords.map((r) => ({ ...r, documentUrl: fileUrl(r.documentPath) })),
    };
  });

  const vehicleBody = z.object({
    sterzoId: z.string().trim().toUpperCase().regex(/^STZ-\d{6}$/, "Use the form STZ-000000"),
    vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/, "A VIN has 17 letters and numbers, without I, O or Q"),
    make: z.string().trim().min(2).max(40),
    model: z.string().trim().min(1).max(60),
    year: z.number().int().min(1950).max(new Date().getFullYear() + 1),
    color: z.string().trim().max(60).nullable().optional(),
    plateNumber: z.string().trim().max(20).nullable().optional(),
    listingStatus: z.enum(["NONE", "DRAFT", "AVAILABLE", "RESERVED", "SOLD"]).optional(),
    listPriceEgp: z.number().positive().nullable().optional(),
  });

  app.post("/admin/vehicles", admin, async (request, reply) => {
    const body = vehicleBody.extend({ mileage: z.number().int().min(0).max(2_000_000).default(0) }).parse(request.body);
    const taken = await prisma.vehicle.findFirst({ where: { OR: [{ sterzoId: body.sterzoId }, { vin: body.vin }] } });
    if (taken) fail(409, "VEHICLE_EXISTS", "A vehicle with this Sterzo ID or VIN exists", "توجد سيارة بنفس رقم ستيرزو أو الشاسيه");
    const vehicle = await prisma.vehicle.create({ data: { ...body, mileageUpdatedAt: new Date() } });
    await prisma.mileageReading.create({ data: { vehicleId: vehicle.id, value: body.mileage, source: "STERZO", submittedById: request.user.userId } });
    await log(request.user.userId, "VEHICLE_CREATED", "Vehicle", vehicle.id, { sterzoId: vehicle.sterzoId });
    return reply.code(201).send({ id: vehicle.id });
  });

  app.patch("/admin/vehicles/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { specifications, blueprint, about, engineering, inspection, diagnostic, ...fields } = vehicleBody
      .omit({ sterzoId: true })
      .extend({
        specifications: jsonObject, blueprint: jsonObject, about: jsonObject,
        engineering: jsonObject, inspection: jsonObject, diagnostic: jsonObject,
      })
      .partial()
      .parse(request.body);
    const text = (o?: Record<string, unknown>) => (o ? JSON.stringify(o) : undefined);
    const before = (await prisma.vehicle.findUnique({ where: { id } })) ?? notFound("Vehicle");
    await prisma.vehicle.update({
      where: { id },
      data: {
        ...fields,
        specificationsJson: text(specifications),
        blueprintJson: text(blueprint),
        aboutJson: text(about),
        engineeringJson: text(engineering),
        inspectionJson: text(inspection),
        diagnosticBaselineJson: text(diagnostic),
      },
    });
    await log(request.user.userId, "VEHICLE_UPDATED", "Vehicle", id, request.body, { vin: before.vin, listingStatus: before.listingStatus });
    return { success: true };
  });

  app.post("/admin/vehicles/:id/ownership", admin, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z.object({ customerId: z.string(), handoverAt: z.coerce.date().optional() }).parse(request.body);
    const customer = (await prisma.customer.findUnique({ where: { id: body.customerId } })) ?? notFound("Customer");
    const vehicle = (await prisma.vehicle.findUnique({ where: { id } })) ?? notFound("Vehicle");
    await prisma.$transaction((tx) => startOwnership(tx, id, body.customerId, body.handoverAt));
    await log(request.user.userId, "OWNERSHIP_STARTED", "Vehicle", id, body);
    await createNotification({
      userId: customer.userId,
      type: "OWNERSHIP_ACTIVATED",
      title: "Your vehicle is in your Garage",
      titleAr: "سيارتك الآن في الجراج",
      body: `${vehicle.make} ${vehicle.model} · ${vehicle.sterzoId}`,
      bodyAr: `${vehicle.make} ${vehicle.model} · ${vehicle.sterzoId}`,
      deepLink: "/garage",
      referenceId: id,
    });
    return reply.code(201).send({ success: true });
  });

  /** NFC opens the Logbook and the QR opens Access. Both only help an owner who is signed in. */
  app.get("/admin/vehicles/:id/links", admin, async (request) => {
    const { id } = request.params as { id: string };
    const v = (await prisma.vehicle.findUnique({ where: { id } })) ?? notFound("Vehicle");
    const qrLink = `sterzo://app/access?v=${v.sterzoId}`;
    return { nfcLink: `sterzo://app/logbook?v=${v.sterzoId}`, qrLink, qrImage: await QRCode.toDataURL(qrLink, { width: 480, margin: 2 }) };
  });

  // ---------- Media ----------

  const mediaBody = z.object({
    mediaType: z.enum(["IMAGE", "VIDEO", "DOCUMENT"]),
    category: z.enum(["EXTERIOR", "INTERIOR", "ENGINEERING", "DELIVERY", "INSPECTION", "MODIFICATIONS", "FILMS"]),
    title: z.string().trim().max(120).optional(),
    titleAr: z.string().trim().max(120).optional(),
    displayOrder: z.number().int().min(0).max(999).optional(),
    isHero: z.boolean().optional(),
    isPublished: z.boolean().optional(),
  });

  app.post("/admin/vehicles/:id/media", admin, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = mediaBody.extend({ filePath: z.string(), posterPath: z.string().optional() }).parse(request.body);
    assertOwnUpload(body.filePath, request.user.userId);
    assertOwnUpload(body.posterPath, request.user.userId);
    const media = await prisma.$transaction(async (tx) => {
      if (body.isHero) await tx.vehicleMedia.updateMany({ where: { vehicleId: id }, data: { isHero: false } });
      return tx.vehicleMedia.create({ data: { ...body, vehicleId: id } });
    });
    await log(request.user.userId, "MEDIA_ADDED", "Vehicle", id, { mediaId: media.id, category: media.category });
    return reply.code(201).send({ id: media.id });
  });

  app.patch("/admin/media/:mediaId", admin, async (request) => {
    const { mediaId } = request.params as { mediaId: string };
    const body = mediaBody.omit({ mediaType: true }).partial().parse(request.body);
    const media = (await prisma.vehicleMedia.findUnique({ where: { id: mediaId } })) ?? notFound("Media");
    await prisma.$transaction(async (tx) => {
      if (body.isHero) await tx.vehicleMedia.updateMany({ where: { vehicleId: media.vehicleId }, data: { isHero: false } });
      await tx.vehicleMedia.update({ where: { id: mediaId }, data: body });
    });
    await log(request.user.userId, "MEDIA_UPDATED", "Vehicle", media.vehicleId, { mediaId, ...body });
    return { success: true };
  });

  // ---------- Logbook review ----------

  app.get("/admin/logbook", admin, async () => {
    const [records, conflicts] = await Promise.all([
      prisma.logbookRecord.findMany({
        where: { verificationStatus: { not: "DRAFT" } },
        include: { vehicle: vehicleLabel, customer: { include: { user: { select: { name: true } } } } },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.mileageReading.findMany({ where: { status: "CONFLICT" }, include: { vehicle: vehicleLabel }, orderBy: { recordedAt: "desc" } }),
    ]);
    return {
      records: records.map(({ customer, documentPath, photosJson, ...r }) => ({
        ...r,
        ownerName: customer?.user.name ?? null,
        documentUrl: fileUrl(documentPath),
        photos: (JSON.parse(photosJson || "[]") as string[]).map(fileUrl),
      })),
      conflicts,
    };
  });

  app.post("/admin/logbook", admin, async (request, reply) => {
    const body = z
      .object({
        vehicleId: z.string(),
        recordType: z.string().trim().min(2).max(80),
        recordDate: z.coerce.date(),
        mileage: z.number().int().min(0).max(2_000_000),
        providerName: z.string().trim().min(2).max(120).default("Sterzo"),
        notes: z.string().trim().max(1000).optional(),
        documentPath: z.string().optional(),
        serviceKey: z.string().max(40).nullable().optional(),
      })
      .parse(request.body);
    assertOwnUpload(body.documentPath, request.user.userId);
    const record = await prisma.logbookRecord.create({
      data: { ...body, sourceType: "STERZO", verificationStatus: "VERIFIED", reviewedById: request.user.userId, reviewedAt: new Date() },
    });
    await syncPulse(body.vehicleId);
    await log(request.user.userId, "RECORD_ADDED", "LogbookRecord", record.id, { recordType: body.recordType, vehicleId: body.vehicleId });
    return reply.code(201).send({ id: record.id });
  });

  app.patch("/admin/logbook/:id/review", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        verificationStatus: z.enum(["UNDER_REVIEW", "VERIFIED", "NEEDS_UPDATE", "REJECTED"]),
        reviewerNotes: z.string().trim().max(500).optional(),
        serviceKey: z.string().max(40).nullable().optional(),
      })
      .refine((b) => !["NEEDS_UPDATE", "REJECTED"].includes(b.verificationStatus) || b.reviewerNotes, {
        message: "Write a reason for the owner",
        path: ["reviewerNotes"],
      })
      .parse(request.body);
    const before = (await prisma.logbookRecord.findUnique({ where: { id } })) ?? notFound("Record");
    const record = await prisma.logbookRecord.update({
      where: { id },
      data: { ...body, reviewedById: request.user.userId, reviewedAt: new Date() },
      include: { customer: true },
    });
    // Evidence that is not accepted cannot close a reminder or set the next one.
    if (body.verificationStatus === "REJECTED" && id.startsWith("rec_booking:")) {
      const job = id.slice(4);
      const booking = await prisma.booking.findUnique({ where: { id: job.slice(8) }, select: { maintenanceEventId: true } });
      if (booking?.maintenanceEventId) {
        await prisma.maintenanceEvent.updateMany({ where: { id: booking.maintenanceEventId, status: "COMPLETED" }, data: { status: "UPCOMING", completedAt: null } });
      }
      await prisma.maintenanceEvent.updateMany({ where: { id: `next_${job}`, status: { in: ["UPCOMING", "ACTION_REQUIRED"] } }, data: { status: "DISMISSED" } });
    }
    await syncPulse(record.vehicleId);
    await log(request.user.userId, `RECORD_${body.verificationStatus}`, "LogbookRecord", id, body, { verificationStatus: before.verificationStatus });
    const copy: Record<string, [string, string]> = {
      VERIFIED: ["Record verified", "تم اعتماد السجل"],
      NEEDS_UPDATE: ["Record needs an update", "السجل يحتاج تعديل"],
      REJECTED: ["Record not accepted", "لم يتم قبول السجل"],
    };
    if (record.customer && copy[body.verificationStatus]) {
      await createNotification({
        userId: record.customer.userId,
        type: "RECORD_REVIEWED",
        title: copy[body.verificationStatus][0],
        titleAr: copy[body.verificationStatus][1],
        body: body.reviewerNotes || record.recordType,
        bodyAr: body.reviewerNotes || record.recordType,
        deepLink: `/logbook/record/${id}`,
        referenceId: id,
        vehicleId: record.vehicleId,
        isAction: body.verificationStatus === "NEEDS_UPDATE",
      });
    }
    return { success: true };
  });

  app.post("/admin/mileage/:id/review", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { decision } = z.object({ decision: z.enum(["ACCEPT", "REJECT"]) }).parse(request.body);
    const reading = await prisma.$transaction(async (tx) => {
      const done = await tx.mileageReading.updateMany({
        where: { id, status: "CONFLICT" },
        data: { status: decision === "ACCEPT" ? "ACCEPTED" : "REJECTED", reviewedAt: new Date() },
      });
      if (done.count === 0) fail(409, "ALREADY_REVIEWED", "This reading was already reviewed", "تمت مراجعة هذه القراءة بالفعل");
      const r = await tx.mileageReading.findUniqueOrThrow({ where: { id } });
      if (decision === "ACCEPT") {
        await tx.vehicle.update({ where: { id: r.vehicleId }, data: { mileage: r.value, mileageSource: r.source, mileageUpdatedAt: r.recordedAt } });
      }
      return r;
    });
    await syncPulse(reading.vehicleId);
    await log(request.user.userId, `MILEAGE_${decision}ED`, "MileageReading", id, { value: reading.value });
    return { success: true };
  });

  app.post("/admin/vehicles/:id/mileage", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { mileage } = z.object({ mileage: z.number().int().min(0).max(2_000_000) }).parse(request.body);
    const reading = await prisma.$transaction((tx) => recordMileage(tx, { vehicleId: id, value: mileage, source: "STERZO", userId: request.user.userId }));
    await syncPulse(id);
    return { status: reading.status };
  });

  // ---------- Pulse & coverage ----------

  app.get("/admin/pulse", admin, async () => {
    const [events, coverage] = await Promise.all([
      prisma.maintenanceEvent.findMany({ include: { vehicle: vehicleLabel }, orderBy: [{ status: "asc" }, { dueDate: "asc" }], take: 300 }),
      prisma.coverageItem.findMany({ where: { archivedAt: null }, include: { vehicle: vehicleLabel }, orderBy: { expiryDate: "asc" }, take: 300 }),
    ]);
    return {
      events: events.map((e) => ({ ...e, ...eventTiming(e, e.vehicle.mileage) })),
      coverage: coverage.map(({ documentPath, ...c }) => ({
        ...c,
        state: coverageState({ ...c, documentPath }, c.vehicle.mileage),
        documentUrl: fileUrl(documentPath),
      })),
    };
  });

  const eventBody = z.object({
    category: z.enum(["ATTENTION", "CARE", "COVERAGE", "OPPORTUNITY", "OWNERSHIP"]),
    title: z.string().trim().min(2).max(100),
    titleAr: z.string().trim().max(100).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
    descriptionAr: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().min(3, "Write where this comes from").max(300),
    dueDate: optionalDate,
    dueMileage: z.number().int().min(0).nullable().optional(),
    intervalStartMileage: z.number().int().min(0).nullable().optional(),
    serviceCategory: z.enum(["SERVICE_BAY", "ROAD_READY", "DETAIL_BAY", "PARTS_DESK"]).nullable().optional(),
  });

  app.post("/admin/events", admin, async (request, reply) => {
    const body = eventBody.extend({ vehicleId: z.string() }).parse(request.body);
    const event = await prisma.maintenanceEvent.create({ data: { ...body, systemType: "CALENDAR", source: "ADMIN", createdById: request.user.userId } });
    await syncPulse(body.vehicleId);
    await log(request.user.userId, "EVENT_CREATED", "MaintenanceEvent", event.id, body);
    return reply.code(201).send({ id: event.id });
  });

  app.patch("/admin/events/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = eventBody.partial().extend({ status: z.enum(["UPCOMING", "COMPLETED", "DISMISSED"]).optional() }).parse(request.body);
    const event = await prisma.maintenanceEvent.update({
      where: { id },
      data: { ...body, ...(body.status === "COMPLETED" ? { completedAt: new Date() } : {}) },
    });
    if (body.status && body.status !== "UPCOMING") await resolveActions(id);
    await syncPulse(event.vehicleId);
    await log(request.user.userId, "EVENT_UPDATED", "MaintenanceEvent", id, body);
    return { success: true };
  });

  const coverageBody = z.object({
    type: z.enum(["INSURANCE", "MANUFACTURER_WARRANTY", "VEHICLE_LICENSE", "BATTERY", "CERAMIC", "PPF", "TYRES", "OTHER"]),
    title: z.string().trim().min(2).max(80),
    titleAr: z.string().trim().max(80).nullable().optional(),
    provider: z.string().trim().max(120).nullable().optional(),
    policyNumber: z.string().trim().max(60).nullable().optional(),
    startDate: optionalDate,
    expiryDate: optionalDate,
    expiryMileage: z.number().int().min(0).nullable().optional(),
    isVerified: z.boolean().optional(),
    needsUpdate: z.boolean().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    documentPath: z.string().optional(),
  });

  app.post("/admin/coverage", admin, async (request, reply) => {
    const body = coverageBody.extend({ vehicleId: z.string() }).parse(request.body);
    assertOwnUpload(body.documentPath, request.user.userId);
    const item = await prisma.coverageItem.create({ data: body });
    await syncPulse(body.vehicleId);
    await log(request.user.userId, "COVERAGE_CREATED", "CoverageItem", item.id, body);
    return reply.code(201).send({ id: item.id });
  });

  app.patch("/admin/coverage/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { archive, ...body } = coverageBody.partial().extend({ archive: z.boolean().optional() }).parse(request.body);
    assertOwnUpload(body.documentPath, request.user.userId);
    const item = await prisma.coverageItem.update({ where: { id }, data: { ...body, ...(archive ? { archivedAt: new Date() } : {}) } });
    await syncPulse(item.vehicleId);
    await log(request.user.userId, archive ? "COVERAGE_ARCHIVED" : "COVERAGE_UPDATED", "CoverageItem", id, body);
    return { success: true };
  });

  // ---------- Owner's Edition ----------

  app.get("/admin/articles", admin, async () => ({
    items: (await prisma.ownersEditionArticle.findMany({ orderBy: [{ section: "asc" }, { displayOrder: "asc" }] })).map(
      ({ blocksJson, ...a }) => ({ ...a, blocks: JSON.parse(blocksJson) })
    ),
  }));

  const articleBody = z.object({
    section: z.enum(["FIRST_CHAPTER", "COST_TO_OWN", "FUTURE_COSTS", "DONT_RUIN_IT", "KNOW_THE_WARNING", "HIDDEN_IN_PLAIN_SIGHT"]),
    title: z.string().trim().min(2).max(120),
    titleAr: z.string().trim().max(120).nullable().optional(),
    summary: z.string().trim().max(300).nullable().optional(),
    summaryAr: z.string().trim().max(300).nullable().optional(),
    blocks: z
      .array(
        z.object({
          type: z.enum(["text", "heading", "note", "table"]),
          en: z.string().max(5000).default(""),
          ar: z.string().max(5000).default(""),
          rows: z.array(z.array(z.string().max(200)).max(4)).max(40).optional(),
          rowsAr: z.array(z.array(z.string().max(200)).max(4)).max(40).optional(),
        })
      )
      .max(60),
    make: z.string().trim().max(40).nullable().optional(),
    model: z.string().trim().max(60).nullable().optional(),
    yearFrom: z.number().int().nullable().optional(),
    yearTo: z.number().int().nullable().optional(),
    sourceNote: z.string().trim().max(500).nullable().optional(),
    reviewedBy: z.string().trim().max(120).nullable().optional(),
    isTechnical: z.boolean().optional(),
    status: z.enum(["DRAFT", "REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"]).optional(),
    displayOrder: z.number().int().optional(),
  });

  /** Technical advice is approved by a named specialist first, then published. General guidance needs only its source. */
  const assertPublishable = (a: { status?: string; sourceNote?: string | null; reviewedBy?: string | null; isTechnical?: boolean }, before = "DRAFT") => {
    if (!["APPROVED", "PUBLISHED"].includes(a.status ?? "")) return;
    if (!a.sourceNote || (a.isTechnical !== false && !a.reviewedBy)) {
      fail(400, "REVIEW_REQUIRED", "Add the source and the specialist who reviewed it", "أضف المصدر واسم المتخصص الذي راجعه");
    }
    if (a.status === "PUBLISHED" && a.isTechnical !== false && !["APPROVED", "PUBLISHED"].includes(before)) {
      fail(400, "APPROVAL_REQUIRED", "Approve the technical article first, then publish it", "اعتمد المقال الفني أولًا ثم انشره");
    }
  };

  app.post("/admin/articles", admin, async (request, reply) => {
    const { blocks, ...body } = articleBody.parse(request.body);
    assertPublishable(body);
    const article = await prisma.ownersEditionArticle.create({
      data: { ...body, slug: reference("art", 10).toLowerCase(), blocksJson: JSON.stringify(blocks), reviewedAt: body.reviewedBy ? new Date() : null },
    });
    await log(request.user.userId, "ARTICLE_CREATED", "OwnersEditionArticle", article.id, { title: article.title, status: article.status });
    return reply.code(201).send({ id: article.id });
  });

  app.patch("/admin/articles/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { blocks, ...body } = articleBody.partial().parse(request.body);
    const before = (await prisma.ownersEditionArticle.findUnique({ where: { id } })) ?? notFound("Article");
    const changed = blocks && JSON.stringify(blocks) !== before.blocksJson;
    // New words on an approved technical article need a new look.
    if (changed && before.isTechnical && body.isTechnical !== false && before.status === "APPROVED" && body.status === "PUBLISHED") {
      fail(400, "APPROVAL_REQUIRED", "The text changed. Approve it again before publishing", "تغير النص. اعتمده مرة أخرى قبل النشر");
    }
    assertPublishable({ ...before, ...body }, before.status);
    await prisma.ownersEditionArticle.update({
      where: { id },
      data: { ...body, ...(blocks ? { blocksJson: JSON.stringify(blocks) } : {}), ...(body.reviewedBy ? { reviewedAt: new Date() } : {}) },
    });
    await log(request.user.userId, "ARTICLE_UPDATED", "OwnersEditionArticle", id, { status: body.status ?? before.status });
    return { success: true };
  });

  // ---------- Partners ----------

  app.get("/admin/partners", admin, async () => {
    const partners = await prisma.partner.findMany({
      include: {
        user: { select: { id: true, username: true, email: true, status: true } },
        branches: true,
        partnerServices: { include: { service: { select: { name: true, nameAr: true, category: true } } } },
        _count: { select: { bookings: true, roadsideRequests: true, products: true } },
      },
      orderBy: { businessName: "asc" },
    });
    return { items: partners.map(({ coverPath, ...p }) => ({ ...p, coverUrl: fileUrl(coverPath) })) };
  });

  app.post("/admin/partners", admin, async (request, reply) => {
    const body = z
      .object({
        businessName: z.string().trim().min(2).max(120),
        businessNameAr: z.string().trim().max(120).optional(),
        category: z.enum(["SERVICE_BAY", "ROADSIDE", "DETAIL_BAY", "PARTS_DESK", "STERZO_SELECT"]),
        phone: z.string().trim().min(8).max(20),
        email: z.string().email().toLowerCase(),
        username: username.optional(),
        password: temporaryPassword,
        isSterzoSelect: z.boolean().default(false),
        branchName: z.string().trim().min(2).default("Main branch"),
        branchCity: z.string().trim().min(2).default("Cairo"),
        branchAddress: z.string().trim().min(4),
      })
      .parse(request.body);
    await assertFree(body);
    const passwordHash = await bcrypt.hash(body.password, 10);
    const partner = await prisma.partner.create({
      data: {
        businessName: body.businessName,
        businessNameAr: body.businessNameAr,
        category: body.category,
        phone: body.phone,
        email: body.email,
        isSterzoSelect: body.isSterzoSelect,
        user: {
          create: {
            name: body.businessName,
            username: body.username,
            email: body.email,
            phone: body.phone,
            passwordHash,
            mustChangePassword: true,
            accountType: "PARTNER",
          },
        },
        branches: { create: { name: body.branchName, city: body.branchCity, address: body.branchAddress } },
      },
    });
    await log(request.user.userId, "PARTNER_CREATED", "Partner", partner.id, { businessName: body.businessName });
    return reply.code(201).send({ id: partner.id });
  });

  app.patch("/admin/partners/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({ status: z.enum(["ACTIVE", "INACTIVE"]), isSterzoSelect: z.boolean(), commissionPct: z.number().min(0).max(50) })
      .partial()
      .parse(request.body);
    await prisma.partner.update({ where: { id }, data: body });
    await log(request.user.userId, "PARTNER_UPDATED", "Partner", id, body);
    return { success: true };
  });

  app.post("/admin/product-requests/:id/assign", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { partnerId } = z.object({ partnerId: z.string() }).parse(request.body);
    const partner = (await prisma.partner.findFirst({ where: { id: partnerId, status: "ACTIVE" } })) ?? notFound("Partner");
    const done = await prisma.productRequest.updateMany({ where: { id, status: "REQUESTED" }, data: { partnerId } });
    if (done.count === 0) fail(400, "INVALID_STATUS_TRANSITION", "Only a new request can be routed", "يمكن توجيه الطلبات الجديدة فقط");
    const r = await prisma.productRequest.findUniqueOrThrow({ where: { id } });
    await createNotification({
      userId: partner.userId,
      type: "PRODUCT_REQUEST_UPDATED",
      title: "New part request",
      titleAr: "طلب قطعة جديد",
      body: `${r.reference} · ${r.itemName}`,
      bodyAr: `${r.reference} · ${r.itemName}`,
      deepLink: `/products?id=${id}`,
      referenceId: id,
      isAction: true,
    });
    await log(request.user.userId, "PART_REQUEST_ROUTED", "ProductRequest", id, { partnerId });
    return { success: true };
  });

  // ---------- Transactions ----------

  app.get("/admin/cases", admin, async () => ({
    items: await prisma.transactionCase.findMany({
      include: { vehicle: vehicleLabel, customer: { include: { user: { select: { name: true } } } } },
      orderBy: { updatedAt: "desc" },
      take: 300,
    }),
  }));

  const caseBody = z.object({
    type: z.enum(["PURCHASE", "SELL", "TRADE_IN", "RESERVATION", "ENQUIRY"]),
    contactName: z.string().trim().min(2).max(80),
    contactPhone: z.string().trim().max(20).optional(),
    customerId: z.string().nullable().optional(),
    vehicleId: z.string().nullable().optional(),
    vehicleLabel: z.string().trim().max(120).optional(),
    amountEgp: z.number().positive().nullable().optional(),
    notes: z.string().trim().max(2000).optional(),
    status: z.enum(["NEW", "IN_REVIEW", "OFFER", "RESERVED", "CLOSED"]).optional(),
  });
  const CASE_PREFIX = { PURCHASE: "PUR", SELL: "SEL", TRADE_IN: "TRD", RESERVATION: "RES", ENQUIRY: "ENQ" };

  app.post("/admin/cases", admin, async (request, reply) => {
    const body = caseBody.parse(request.body);
    const created = await prisma.transactionCase.create({ data: { ...body, reference: reference(CASE_PREFIX[body.type]) } });
    await log(request.user.userId, "CASE_CREATED", "TransactionCase", created.id, { reference: created.reference });
    return reply.code(201).send({ id: created.id, reference: created.reference });
  });

  app.patch("/admin/cases/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = caseBody.omit({ type: true }).partial().parse(request.body);
    const current = (await prisma.transactionCase.findUnique({ where: { id } })) ?? notFound("Case");
    if (current.status === "HANDED_OVER") fail(400, "CASE_CLOSED", "This case is complete", "هذه الحالة مكتملة");
    const updated = await prisma.transactionCase.update({ where: { id }, data: body });
    // A reserved car must not stay on offer.
    if (body.status === "RESERVED" && updated.vehicleId) {
      await prisma.vehicle.updateMany({ where: { id: updated.vehicleId, listingStatus: "AVAILABLE" }, data: { listingStatus: "RESERVED" } });
    }
    if (body.status === "CLOSED" && updated.vehicleId && current.status === "RESERVED") {
      await prisma.vehicle.updateMany({ where: { id: updated.vehicleId, listingStatus: "RESERVED" }, data: { listingStatus: "AVAILABLE" } });
    }
    await log(request.user.userId, "CASE_UPDATED", "TransactionCase", id, body, { status: current.status });
    return { success: true };
  });

  /** Signature Handover: the sale is done, ownership starts and the First Chapter days begin. */
  app.post("/admin/cases/:id/handover", admin, async (request) => {
    const { id } = request.params as { id: string };
    const c = (await prisma.transactionCase.findUnique({ where: { id } })) ?? notFound("Case");
    if (!["PURCHASE", "RESERVATION"].includes(c.type) || !c.vehicleId || !c.customerId) {
      fail(400, "HANDOVER_NOT_READY", "Link the vehicle and the customer account first", "اربط السيارة وحساب العميل أولًا");
    }
    await prisma.$transaction(async (tx) => {
      const done = await tx.transactionCase.updateMany({ where: { id, status: { notIn: ["HANDED_OVER", "CLOSED"] } }, data: { status: "HANDED_OVER" } });
      if (done.count === 0) fail(409, "CASE_CLOSED", "This case is already closed", "هذه الحالة مغلقة بالفعل");
      await startOwnership(tx, c.vehicleId!, c.customerId!, new Date());
    });
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: c.customerId! } });
    await createNotification({
      userId: customer.userId,
      type: "OWNERSHIP_ACTIVATED",
      title: "Welcome to your First Chapter",
      titleAr: "أهلًا بك في فصلك الأول",
      body: "Your vehicle is now in your Garage.",
      bodyAr: "سيارتك الآن في الجراج.",
      deepLink: "/garage",
      referenceId: c.vehicleId,
    });
    await log(request.user.userId, "SIGNATURE_HANDOVER", "TransactionCase", id, { vehicleId: c.vehicleId, customerId: c.customerId });
    return { success: true };
  });

  // ---------- Commercial ----------

  app.get("/admin/settings", admin, getSettings);

  app.patch("/admin/settings", admin, async (request) => {
    const text = z.string().trim().max(20_000);
    const body = z
      .object({
        privilegesEnabled: z.boolean(),
        firstChapterDays: z.number().int().min(1).max(730),
        bookingReminderHours: z.array(z.number().int().min(1).max(168)).max(4).transform((h) => [...new Set(h)].sort((a, b) => b - a)),
        quietFrom: z.string().regex(hhmm),
        quietTo: z.string().regex(hhmm),
        supportPhone: text, supportWhatsapp: text, supportEmail: text,
        privacyPolicy: text, privacyPolicyAr: text, termsOfUse: text, termsOfUseAr: text,
      })
      .partial()
      .parse(request.body);
    const before = await getSettings();
    const after = await saveSettings(body);
    await log(request.user.userId, "SETTINGS_UPDATED", "AppSetting", Object.keys(body).join(","), body, { privilegesEnabled: before.privilegesEnabled });
    return after;
  });

  /** One month per partner: completed work, the agreed commission and vouchers to reimburse. */
  app.get("/admin/reconciliation", admin, async (request) => {
    const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(request.query);
    const from = new Date(`${month}-01T00:00:00Z`);
    const to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + 1);
    const period = { gte: from, lt: to };
    const partners = await prisma.partner.findMany({
      include: {
        bookings: { where: { status: "COMPLETED", completedAt: period }, select: { finalAmountEgp: true } },
        roadsideRequests: { where: { status: "COMPLETED", completedAt: period }, select: { finalAmountEgp: true } },
        redemptions: { where: { status: "FULFILLED", fulfilledAt: period }, include: { reward: { select: { valueEgp: true } } } },
      },
      orderBy: { businessName: "asc" },
    });
    return {
      month,
      items: partners.map((p) => {
        const jobs = [...p.bookings, ...p.roadsideRequests];
        const revenueEgp = jobs.reduce((sum, j) => sum + (j.finalAmountEgp ?? 0), 0);
        const commissionEgp = Math.round(revenueEgp * p.commissionPct) / 100;
        const vouchersEgp = p.redemptions.reduce((sum, r) => sum + (r.reward.valueEgp ?? 0), 0);
        return {
          partnerId: p.id, businessName: p.businessName, jobs: jobs.length, revenueEgp,
          commissionPct: p.commissionPct, commissionEgp, vouchers: p.redemptions.length, vouchersEgp,
          netDueToSterzoEgp: commissionEgp - vouchersEgp,
        };
      }),
    };
  });

  // ---------- Notifications ----------

  app.get("/admin/notifications", admin, async () => {
    const items = await prisma.notification.findMany({
      where: { user: { accountType: { not: "ADMIN" } } },
      include: { user: { select: { name: true, accountType: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { items };
  });

  const messageBody = z
    .object({
      audience: z.enum(["ONE", "CUSTOMERS", "PARTNERS"]),
      userId: z.string().optional(),
      make: z.string().trim().max(40).optional(),
      // Critical is only for real emergencies, and those come from the job itself, not from a typed message.
      priority: z.union([z.literal(2), z.literal(3), z.literal(4)]).default(3),
      title: z.string().trim().min(2).max(100),
      titleAr: z.string().trim().max(100).optional(),
      body: z.string().trim().min(2).max(500),
      bodyAr: z.string().trim().max(500).optional(),
      deepLink: z.string().trim().regex(/^\/[\w/:-]*$/, "Choose a page inside the app").max(120).optional(),
      sendAt: z.coerce.date().optional(),
    })
    .refine((b) => b.audience !== "ONE" || b.userId, { message: "Choose who receives it", path: ["userId"] });

  /** Who would get it if it were sent now. */
  app.post("/admin/notifications/preview", admin, async (request) => {
    const body = z.object({ audience: z.enum(["ONE", "CUSTOMERS", "PARTNERS"]), userId: z.string().optional(), make: z.string().optional() }).parse(request.body);
    const users = await messageAudience(body);
    return { count: users.length, names: users.slice(0, 8).map((u) => u.name) };
  });

  app.post("/admin/notifications", admin, async (request, reply) => {
    const { sendAt, ...payload } = messageBody.parse(request.body);
    const now = new Date();
    if (sendAt && sendAt < now) fail(400, "PAST_DATE", "Choose a time in the future", "اختر وقتًا قادمًا");
    const users = await messageAudience(payload);
    if (users.length === 0) fail(400, "EMPTY_AUDIENCE", "Nobody matches this audience", "لا يوجد أحد في هذه الفئة");
    const key = reference("MSG", 10);
    const job = await prisma.scheduledNotification.create({
      data: { source: "MESSAGE", sourceId: key, dedupeKey: key, sendAt: sendAt ?? now, payload: JSON.stringify(payload satisfies MessagePayload), createdById: request.user.userId },
    });
    await log(request.user.userId, sendAt ? "MESSAGE_SCHEDULED" : "MESSAGE_SENT", "ScheduledNotification", job.id, { ...payload, sendAt, recipients: users.length });
    const status = sendAt ? "QUEUED" : await dispatch(job, now);
    return reply.code(201).send({ id: job.id, status, recipients: users.length });
  });

  /** Everything the schedule sent, will send or could not send. */
  app.get("/admin/schedule", admin, async () => {
    const [rows, last] = await Promise.all([
      prisma.scheduledNotification.findMany({ orderBy: [{ updatedAt: "desc" }], take: 200 }),
      lastRun(),
    ]);
    const users = await prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => (r.userId ? [r.userId] : [])) } }, select: { id: true, name: true } });
    const names = new Map(users.map((u) => [u.id, u.name]));
    return {
      last,
      items: rows.map(({ payload, ...r }) => {
        const p = JSON.parse(payload) as Partial<MessagePayload> & { hours?: number };
        // A personal reminder is the owner's own business: staff see that it ran, not what it says.
        return {
          ...r,
          title: r.source === "MESSAGE" ? p.title : null,
          titleAr: r.source === "MESSAGE" ? p.titleAr : null,
          body: r.source === "MESSAGE" ? p.body : null,
          audience: p.audience ?? null,
          hours: p.hours ?? null,
          recipientName: r.userId ? (names.get(r.userId) ?? null) : null,
        };
      }),
    };
  });

  app.post("/admin/schedule/:id/cancel", admin, async (request) => {
    const { id } = request.params as { id: string };
    const done = await prisma.scheduledNotification.updateMany({ where: { id, source: "MESSAGE", status: "QUEUED" }, data: { status: "CANCELLED" } });
    if (done.count === 0) fail(409, "ALREADY_SENT", "This message was already sent or cancelled", "تم إرسال هذه الرسالة أو إلغاؤها بالفعل");
    await log(request.user.userId, "MESSAGE_CANCELLED", "ScheduledNotification", id);
    return { success: true };
  });

  app.post("/admin/schedule/:id/retry", admin, async (request) => {
    const { id } = request.params as { id: string };
    const done = await prisma.scheduledNotification.updateMany({ where: { id, status: "FAILED" }, data: { status: "QUEUED", attempts: 0, sendAt: new Date() } });
    if (done.count === 0) fail(409, "NOT_FAILED", "Only a failed message can be sent again", "يمكن إعادة إرسال الرسائل الفاشلة فقط");
    await log(request.user.userId, "MESSAGE_RETRIED", "ScheduledNotification", id);
    return { status: await dispatch(await prisma.scheduledNotification.findUniqueOrThrow({ where: { id } })) };
  });

  app.post("/admin/schedule/run", admin, async (request) => {
    const run = await tick();
    await log(request.user.userId, "SCHEDULE_RUN", "ScheduledNotification", "all", run);
    return run;
  });

  // ---------- Maintenance rules ----------

  const ruleBody = z.object({
    title: z.string().trim().min(2).max(100),
    titleAr: z.string().trim().max(100).nullable().optional(),
    make: z.string().trim().min(2).max(40),
    model: z.string().trim().max(60).nullable().optional(),
    yearFrom: z.number().int().min(1950).max(2100).nullable().optional(),
    yearTo: z.number().int().min(1950).max(2100).nullable().optional(),
    engine: z.string().trim().max(60).nullable().optional(),
    serviceKey: z.string().trim().min(2).max(40),
    intervalKm: z.number().int().min(500).max(300_000).nullable().optional(),
    intervalMonths: z.number().int().min(1).max(120).nullable().optional(),
    noticeKm: z.number().int().min(0).max(10_000).default(500),
    noticeDays: z.number().int().min(0).max(120).default(14),
    source: z.string().trim().min(3, "Write where the interval comes from").max(300),
  }).refine((r) => r.intervalKm || r.intervalMonths, { message: "Enter kilometres, months or both", path: ["intervalKm"] });

  const vehiclesFor = (make: string) => prisma.vehicle.findMany({ where: { make: { equals: make, mode: "insensitive" }, ownerships: { some: { ownershipStatus: "ACTIVE" } } }, select: { id: true } });
  const recalculate = async (make: string) => {
    for (const v of await vehiclesFor(make)) await syncPulse(v.id);
  };

  app.get("/admin/rules", admin, async () => {
    const [items, services, events, last] = await Promise.all([
      prisma.maintenanceRule.findMany({ orderBy: [{ status: "asc" }, { make: "asc" }, { title: "asc" }] }),
      prisma.serviceCatalog.findMany({ where: { createsRecord: true, routeKey: { not: null } }, select: { routeKey: true, name: true, nameAr: true }, orderBy: { displayOrder: "asc" } }),
      prisma.maintenanceEvent.groupBy({ by: ["ruleId"], where: { ruleId: { not: null }, status: { in: ["UPCOMING", "ACTION_REQUIRED"] } }, _count: true }),
      lastRun(),
    ]);
    const open = new Map(events.map((e) => [e.ruleId, e._count]));
    return { items: items.map((r) => ({ ...r, openEvents: open.get(r.id) ?? 0 })), services, last };
  });

  app.post("/admin/rules", admin, async (request, reply) => {
    const rule = await prisma.maintenanceRule.create({ data: ruleBody.parse(request.body) });
    await log(request.user.userId, "RULE_CREATED", "MaintenanceRule", rule.id, rule);
    return reply.code(201).send({ id: rule.id });
  });

  /** Editing an approved rule makes a new version that waits for approval again. */
  app.put("/admin/rules/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = ruleBody.parse(request.body);
    const before = (await prisma.maintenanceRule.findUnique({ where: { id } })) ?? notFound("Rule");
    await prisma.maintenanceRule.update({
      where: { id },
      data: { ...body, status: "DRAFT", approvedAt: null, approvedById: null, version: before.status === "DRAFT" ? before.version : before.version + 1 },
    });
    await log(request.user.userId, "RULE_UPDATED", "MaintenanceRule", id, body, before);
    if (before.status === "APPROVED") await recalculate(before.make);
    return { success: true };
  });

  app.post("/admin/rules/:id/status", admin, async (request) => {
    const { id } = request.params as { id: string };
    const { status } = z.object({ status: z.enum(["APPROVED", "RETIRED"]) }).parse(request.body);
    const rule = await prisma.maintenanceRule.update({
      where: { id },
      data: { status, ...(status === "APPROVED" ? { approvedAt: new Date(), approvedById: request.user.userId } : {}) },
    });
    await recalculate(rule.make);
    await log(request.user.userId, `RULE_${status}`, "MaintenanceRule", id, { version: rule.version });
    return { success: true, vehicles: (await vehiclesFor(rule.make)).length };
  });

  // ---------- Staff & audit ----------

  const staffRole = z.enum(["FULL", "OPERATIONS", "CONTENT"]).default("OPERATIONS");

  app.get("/admin/staff", admin, async () => ({
    items: await prisma.user.findMany({
      where: { accountType: "ADMIN" },
      select: { id: true, name: true, username: true, email: true, status: true, staffRole: true, mustChangePassword: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  }));

  app.patch("/admin/staff/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ staffRole }).parse(request.body);
    if (id === request.user.userId) fail(400, "CANNOT_CHANGE_SELF", "Another admin must change your role", "يجب أن يغير دورك مدير آخر");
    const done = await prisma.user.updateMany({ where: { id, accountType: "ADMIN" }, data: body });
    if (done.count === 0) notFound("Staff member");
    await log(request.user.userId, "STAFF_ROLE_CHANGED", "User", id, body);
    return { success: true };
  });

  app.post("/admin/staff", admin, async (request, reply) => {
    const body = z
      .object({ name: z.string().trim().min(2).max(80), username, email: z.string().email().toLowerCase().optional(), password: temporaryPassword, staffRole })
      .parse(request.body);
    await assertFree(body);
    const { password, ...fields } = body;
    const user = await prisma.user.create({
      data: { ...fields, passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, accountType: "ADMIN" },
    });
    await log(request.user.userId, "STAFF_CREATED", "User", user.id, { username: user.username });
    return reply.code(201).send({ id: user.id });
  });

  app.get("/admin/audit-logs", admin, async () => ({
    items: await prisma.auditLog.findMany({
      include: { actor: { select: { name: true, accountType: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  }));
}
