import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { createNotification, notifyAdmins, recordAuditLog, resolveActions } from "../lib/audit.js";
import { CAIRO, isZone } from "../lib/clock.js";
import { fail, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { ownedVehicle } from "../lib/ownership.js";
import { reference } from "../lib/reference.js";
import { nextOccurrence, occurrenceAt, syncReminder, tick } from "../lib/schedule.js";
import { hhmm, isoDate } from "../lib/slots.js";

const customer = { preHandler: [requireRole("CUSTOMER")] };

// ---------- Personal reminders ----------

const reminderBody = z.object({
  title: z.string().trim().min(2).max(100),
  notes: z.string().trim().max(500).nullable().optional(),
  date: z.string().regex(isoDate),
  time: z.string().regex(hhmm),
  timezone: z.string().max(60).refine(isZone, "Unknown time zone").default(CAIRO),
  leadMinutes: z.union([z.literal(0), z.literal(60), z.literal(120), z.literal(1440)]).default(60),
  recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY"]).default("NONE"),
});

type Reminder = Prisma.PersonalReminderGetPayload<{ include: { vehicle: { select: { make: true; model: true; year: true } } } }>;
const reminderInclude = { vehicle: { select: { make: true, model: true, year: true } } } as const;
const reminderView = ({ customerId: _c, ownershipId: _o, idempotencyKey: _k, revision: _r, ...r }: Reminder) => r;

/** A reminder belongs to one owner during one ownership. A later owner of the car never sees it. */
async function ownReminder(request: FastifyRequest): Promise<Reminder> {
  const { id } = request.params as { id: string };
  const r = await prisma.personalReminder.findFirst({ where: { id, customerId: request.user.customerId }, include: reminderInclude });
  const active = r && (await prisma.vehicleOwnership.count({ where: { id: r.ownershipId, ownershipStatus: "ACTIVE" } }));
  return active ? r! : notFound("Reminder");
}

async function reminderRoutes(app: FastifyInstance) {
  app.post("/vehicles/:id/reminders", customer, async (request, reply) => {
    const { id: vehicleId } = request.params as { id: string };
    const { date, time, idempotencyKey, ...body } = reminderBody.extend({ idempotencyKey: z.string().min(8).max(80).optional() }).parse(request.body);
    await ownedVehicle(request.user.customerId, vehicleId);
    const customerId = request.user.customerId!;
    if (idempotencyKey) {
      const existing = await prisma.personalReminder.findUnique({ where: { idempotencyKey }, include: reminderInclude });
      if (existing && existing.customerId === customerId) return reminderView(existing);
    }
    const dueAt = occurrenceAt({ localDate: date, localTime: time, timezone: body.timezone, recurrence: body.recurrence }, 0);
    if (dueAt <= new Date()) fail(400, "PAST_DATE", "Choose a time in the future", "اختر وقتًا قادمًا");
    const ownership = await prisma.vehicleOwnership.findFirstOrThrow({ where: { customerId, vehicleId, ownershipStatus: "ACTIVE" } });
    const created = await prisma.personalReminder.create({
      data: { ...body, localDate: date, localTime: time, dueAt, customerId, vehicleId, ownershipId: ownership.id, idempotencyKey },
      include: reminderInclude,
    });
    await syncReminder(created.id);
    return reply.code(201).send(reminderView(created));
  });

  app.get("/reminders/:id", customer, async (request) => reminderView(await ownReminder(request)));

  app.patch("/reminders/:id", customer, async (request) => {
    const { date, time, ...body } = reminderBody.parse(request.body);
    const r = await ownReminder(request);
    const dueAt = occurrenceAt({ localDate: date, localTime: time, timezone: body.timezone, recurrence: body.recurrence }, 0);
    if (dueAt <= new Date()) fail(400, "PAST_DATE", "Choose a time in the future", "اختر وقتًا قادمًا");
    // A new revision, so a job queued for the old version can never be sent.
    await prisma.personalReminder.update({
      where: { id: r.id },
      data: { ...body, localDate: date, localTime: time, dueAt, occurrence: 0, snoozedUntil: null, status: "ACTIVE", revision: { increment: 1 } },
    });
    await syncReminder(r.id);
    return reminderView(await ownReminder(request));
  });

  /** Done closes this occurrence. A repeating reminder moves to its next one. */
  app.post("/reminders/:id/done", customer, async (request) => {
    const r = await ownReminder(request);
    if (r.status !== "ACTIVE") return reminderView(r);
    const next = r.recurrence === "NONE" ? null : nextOccurrence(r);
    await prisma.personalReminder.update({
      where: { id: r.id },
      data: {
        lastDoneAt: new Date(),
        snoozedUntil: null,
        ...(next === null ? { status: "DONE" } : { occurrence: next, dueAt: occurrenceAt(r, next) }),
      },
    });
    await syncReminder(r.id);
    return reminderView(await ownReminder(request));
  });

  app.post("/reminders/:id/snooze", customer, async (request) => {
    const { minutes } = z.object({ minutes: z.number().int().min(5).max(10_080) }).parse(request.body);
    const r = await ownReminder(request);
    if (r.status !== "ACTIVE") fail(400, "REMINDER_ENDED", "This reminder has ended", "انتهى هذا التذكير");
    await prisma.personalReminder.update({ where: { id: r.id }, data: { snoozedUntil: new Date(Date.now() + minutes * 60_000) } });
    await syncReminder(r.id);
    return reminderView(await ownReminder(request));
  });

  /** Ends the reminder and every later occurrence. */
  app.post("/reminders/:id/cancel", customer, async (request) => {
    const r = await ownReminder(request);
    await prisma.personalReminder.update({ where: { id: r.id }, data: { status: "CANCELLED", snoozedUntil: null } });
    await syncReminder(r.id);
    return { success: true };
  });
}

// ---------- A finished or open job, seen by feedback and issues ----------

const jobKey = z.string().regex(/^(booking|roadside|product):[\w-]+$/);

async function ownJob(customerId: string, key: string) {
  const [kind, id] = key.split(":");
  if (kind === "booking") {
    const b = (await prisma.booking.findFirst({ where: { id, customerId }, include: { service: true } })) ?? notFound("Booking");
    return { partnerId: b.partnerId as string | null, status: b.status, label: `${b.reference} · ${b.service.name}`, labelAr: `${b.reference} · ${b.service.nameAr ?? b.service.name}` };
  }
  if (kind === "roadside") {
    const r = (await prisma.roadsideRequest.findFirst({ where: { id, customerId } })) ?? notFound("Request");
    return { partnerId: r.partnerId as string | null, status: r.status, label: `${r.reference} · Roadside`, labelAr: `${r.reference} · مساعدة على الطريق` };
  }
  const p = (await prisma.productRequest.findFirst({ where: { id, customerId } })) ?? notFound("Request");
  return { partnerId: p.partnerId, status: p.status, label: `${p.reference} · ${p.itemName}`, labelAr: `${p.reference} · ${p.itemName}` };
}

async function feedbackRoutes(app: FastifyInstance) {
  /** What the owner already said about this job. */
  app.get("/jobs/:key/care", customer, async (request) => {
    const key = jobKey.parse((request.params as { key: string }).key);
    const customerId = request.user.customerId!;
    await ownJob(customerId, key);
    const [feedback, issues] = await Promise.all([
      prisma.serviceFeedback.findFirst({ where: { jobKey: key, customerId }, select: { rating: true, comment: true, updatedAt: true } }),
      prisma.issueReport.findMany({ where: { jobKey: key, customerId }, select: { id: true, reference: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
    ]);
    return { feedback, issues };
  });

  app.put("/jobs/:key/feedback", customer, async (request) => {
    const key = jobKey.parse((request.params as { key: string }).key);
    const body = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }).parse(request.body);
    const customerId = request.user.customerId!;
    const job = await ownJob(customerId, key);
    if (job.status !== "COMPLETED") fail(400, "JOB_OPEN", "You can rate the job when it is finished", "يمكنك التقييم بعد انتهاء الخدمة");
    await prisma.serviceFeedback.upsert({
      where: { jobKey: key },
      update: { rating: body.rating, comment: body.comment ?? null },
      create: { ...body, jobKey: key, customerId, partnerId: job.partnerId },
    });
    return { success: true };
  });
}

// ---------- Report an issue ----------

const issueInclude = {
  updates: { orderBy: { createdAt: "asc" as const } },
  customer: { include: { user: { select: { id: true, name: true, phone: true } } } },
  partner: { select: { id: true, userId: true, businessName: true, businessNameAr: true } },
} satisfies Prisma.IssueReportInclude;
type Issue = Prisma.IssueReportGetPayload<{ include: typeof issueInclude }>;

export function issueView(i: Issue, role: string) {
  const { photosJson, customer: c, partner, updates, idempotencyKey: _k, ...rest } = i;
  return {
    ...rest,
    photos: (JSON.parse(photosJson) as string[]).map(fileUrl),
    partner: partner && { id: partner.id, businessName: partner.businessName, businessNameAr: partner.businessNameAr },
    customer: { id: c.id, name: c.user.name, phone: role === "ADMIN" ? c.user.phone : null },
    updates: updates
      .filter((u) => role === "ADMIN" || !u.internal)
      // Sterzo answers with one voice; the owner does not need to know who was on shift.
      .map(({ authorId: _a, ...u }) => (role === "ADMIN" || u.authorRole !== "ADMIN" ? u : { ...u, authorName: "Sterzo" })),
  };
}

async function loadIssue(request: FastifyRequest): Promise<Issue> {
  const { id } = request.params as { id: string };
  const { accountType, customerId, partnerId } = request.user;
  const scope =
    accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId, sharedWithPartner: true } : {};
  return (await prisma.issueReport.findFirst({ where: { id, ...scope }, include: issueInclude })) ?? notFound("Report");
}

const tellIssue = (i: Issue, to: "CUSTOMER" | "PARTNER", title: string, titleAr: string, body: string, isAction = false) => {
  const userId = to === "CUSTOMER" ? i.customer.user.id : i.partner?.userId;
  if (!userId) return Promise.resolve(null);
  return createNotification({
    userId,
    type: "ISSUE_UPDATED",
    title,
    titleAr,
    body: `${i.reference} · ${body}`,
    bodyAr: `${i.reference} · ${body}`,
    deepLink: to === "CUSTOMER" ? `/issues/${i.id}` : `/issues?id=${i.id}`,
    referenceId: i.id,
    isAction,
  });
};

async function issueRoutes(app: FastifyInstance) {
  app.post("/issues", customer, async (request, reply) => {
    const body = z
      .object({
        jobKey,
        category: z.enum(["QUALITY", "PRICE", "DELAY", "DAMAGE", "BEHAVIOUR", "OTHER"]),
        description: z.string().trim().min(10).max(2000),
        photos: z.array(z.string()).max(6).default([]),
        idempotencyKey: z.string().min(8).max(80).optional(),
      })
      .parse(request.body);
    const customerId = request.user.customerId!;
    if (body.idempotencyKey) {
      const existing = await prisma.issueReport.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
      if (existing && existing.customerId === customerId) return { id: existing.id, reference: existing.reference };
    }
    body.photos.forEach((p) => assertOwnUpload(p, request.user.userId));
    const job = await ownJob(customerId, body.jobKey);
    const { photos, ...fields } = body;
    const created = await prisma.issueReport.create({
      data: { ...fields, photosJson: JSON.stringify(photos), reference: reference("IS"), customerId, partnerId: job.partnerId, jobLabel: job.label, jobLabelAr: job.labelAr },
    });
    await notifyAdmins({
      type: "ISSUE_REPORTED",
      title: "A customer reported an issue",
      titleAr: "عميل أبلغ عن مشكلة",
      body: `${created.reference} · ${job.label}`,
      bodyAr: `${created.reference} · ${job.labelAr}`,
      deepLink: `/access?tab=issues&id=${created.id}`,
      referenceId: created.id,
      isAction: true,
    });
    return reply.code(201).send({ id: created.id, reference: created.reference });
  });

  app.get("/issues", { preHandler: [requireRole("CUSTOMER", "PARTNER", "ADMIN")] }, async (request) => {
    const { accountType, customerId, partnerId } = request.user;
    const items = await prisma.issueReport.findMany({
      where: accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId, sharedWithPartner: true } : {},
      include: issueInclude,
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return { items: items.map((i) => issueView(i, accountType)) };
  });

  app.get("/issues/:id", { preHandler: [requireRole("CUSTOMER", "PARTNER", "ADMIN")] }, async (request) =>
    issueView(await loadIssue(request), request.user.accountType)
  );

  app.post("/issues/:id/messages", { preHandler: [requireRole("CUSTOMER", "PARTNER")] }, async (request) => {
    const { message } = z.object({ message: z.string().trim().min(2).max(2000) }).parse(request.body);
    const i = await loadIssue(request);
    if (i.status === "CLOSED") fail(400, "ISSUE_CLOSED", "This report is closed", "هذا البلاغ مغلق");
    const role = request.user.accountType;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    await prisma.issueUpdate.create({ data: { issueId: i.id, authorRole: role, authorId: user.id, authorName: user.name, message } });
    // An answer to Sterzo's question puts the report back in review.
    await prisma.issueReport.update({ where: { id: i.id }, data: { ...(i.status === "AWAITING_INFO" && role === "CUSTOMER" ? { status: "IN_REVIEW" } : {}), updatedAt: new Date() } });
    await resolveActions(i.id, user.id);
    await notifyAdmins({
      type: "ISSUE_UPDATED",
      title: "New reply on a report",
      titleAr: "رد جديد على بلاغ",
      body: `${i.reference} · ${user.name}`,
      bodyAr: `${i.reference} · ${user.name}`,
      deepLink: `/access?tab=issues&id=${i.id}`,
      referenceId: i.id,
    });
    return issueView(await loadIssue(request), role);
  });

  app.patch("/admin/issues/:id", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const body = z
      .object({
        status: z.enum(["IN_REVIEW", "AWAITING_INFO", "RESOLVED", "CLOSED"]).optional(),
        assignedToId: z.string().nullable().optional(),
        sharedWithPartner: z.boolean().optional(),
        message: z.string().trim().min(2).max(2000).optional(),
        internal: z.boolean().default(false),
      })
      .refine((b) => !["AWAITING_INFO", "RESOLVED", "CLOSED"].includes(b.status ?? "") || (b.message && !b.internal), {
        message: "Write what the customer should know",
        path: ["message"],
      })
      .parse(request.body);
    const i = await loadIssue(request);
    const admin = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    await prisma.$transaction(async (tx) => {
      await tx.issueReport.update({
        where: { id: i.id },
        data: {
          ...(body.status ? { status: body.status, closedAt: ["RESOLVED", "CLOSED"].includes(body.status) ? new Date() : null } : {}),
          ...(body.assignedToId !== undefined ? { assignedToId: body.assignedToId } : {}),
          ...(body.sharedWithPartner !== undefined ? { sharedWithPartner: body.sharedWithPartner } : {}),
          updatedAt: new Date(),
        },
      });
      if (body.message || (body.status && body.status !== i.status)) {
        await tx.issueUpdate.create({
          data: { issueId: i.id, authorRole: "ADMIN", authorId: admin.id, authorName: admin.name, status: body.status, message: body.message, internal: body.internal },
        });
      }
    });
    await recordAuditLog({ actorId: admin.id, action: "ISSUE_UPDATED", entityType: "IssueReport", entityId: i.id, beforeData: { status: i.status }, afterData: body });
    await resolveActions(i.id);
    if (!body.internal && (body.message || (body.status && body.status !== i.status))) {
      const asks = body.status === "AWAITING_INFO";
      await tellIssue(i, "CUSTOMER", asks ? "Sterzo needs a detail from you" : "Update on your report", asks ? "ستيرزو تحتاج معلومة منك" : "تحديث على بلاغك", body.message ?? i.jobLabel, asks);
    }
    if (body.sharedWithPartner && !i.sharedWithPartner) await tellIssue(i, "PARTNER", "Sterzo needs your answer", "ستيرزو تحتاج ردك", i.jobLabel, true);
    return issueView(await loadIssue(request), "ADMIN");
  });

  app.get("/admin/feedback", { preHandler: [requireRole("ADMIN")] }, async () => {
    const items = await prisma.serviceFeedback.findMany({
      include: { partner: { select: { id: true, businessName: true } }, customer: { include: { user: { select: { name: true } } } } },
      orderBy: { updatedAt: "desc" },
      take: 300,
    });
    return { items: items.map(({ customer: c, ...f }) => ({ ...f, customerName: c.user.name })) };
  });
}

export async function careRoutes(app: FastifyInstance) {
  await reminderRoutes(app);
  await feedbackRoutes(app);
  await issueRoutes(app);

  /** Called every minute by the database's own scheduler. The secret lives only in the database. */
  app.post("/internal/tick", async (request) => {
    const row = await prisma.appSetting.findUnique({ where: { key: "cron.secret" } });
    const given = Buffer.from(String(request.headers["x-cron-secret"] ?? ""));
    const expected = Buffer.from(row?.value ?? "");
    if (!row || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return notFound("Page");
    return tick();
  });
}
