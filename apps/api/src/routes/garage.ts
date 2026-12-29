import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { MaintenanceEvent, VehicleMedia } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { notifyAdmins, resolveActions } from "../lib/audit.js";
import { fail, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { getSettings } from "../lib/settings.js";
import { reference } from "../lib/reference.js";
import { realtimeHub } from "../lib/realtime.js";
import { bookingStart } from "../lib/schedule.js";
import {
  DAY,
  coverageState,
  daysUntil,
  describeEvent,
  garageStatus,
  openEventsByUrgency,
  ownedVehicle,
  recordMileage,
  syncPulse,
} from "../lib/ownership.js";

const customer = { preHandler: [requireRole("CUSTOMER")] };

const CHAPTERS = [
  ["01", "OVERVIEW", "Overview", "نظرة عامة", "Summary at a glance", "ملخص سريع"],
  ["02", "IDENTITY", "Vehicle Identity", "هوية السيارة", "VIN, build, specs", "رقم الشاسيه والمواصفات"],
  ["03", "BLUEPRINT", "Vehicle Blueprint", "مخطط السيارة", "Build sheet & options", "التجهيزات والإضافات"],
  ["04", "MODEL", "About This Model", "عن هذا الطراز", "History & generation", "التاريخ والجيل"],
  ["05", "ENGINEERING", "Engineering Highlights", "أبرز النقاط الهندسية", "What makes it special", "ما يميزها"],
  ["06", "INSPECTION", "Initial Inspection", "الفحص المبدئي", "The documented baseline", "الحالة الموثقة عند البداية"],
  ["07", "DIAGNOSTIC", "Diagnostic Baseline", "مرجع التشخيص", "Recorded specialist scan", "فحص كمبيوتر مسجل"],
  ["08", "RECORDS", "Records & Timeline", "السجلات والخط الزمني", "Service and mileage", "الصيانة والعداد"],
  ["09", "DOCUMENTS", "Documents", "المستندات", "Invoices and reports", "الفواتير والتقارير"],
  ["10", "GALLERY", "Gallery", "معرض الصور", "The visual record", "السجل المصور"],
  ["11", "EDITION", "Owner's Edition", "دليل المالك", "Understand your vehicle", "افهم سيارتك"],
  ["12", "CHAIN", "Chain Record", "سجل التسلسل", "Ownership continuity", "تسلسل الملكية"],
] as const;

function parse(json: string): Record<string, unknown> {
  try {
    return JSON.parse(json || "{}");
  } catch {
    return {};
  }
}

function mediaView(m: VehicleMedia) {
  return {
    id: m.id,
    mediaType: m.mediaType,
    category: m.category,
    title: m.title,
    titleAr: m.titleAr,
    source: m.source,
    isHero: m.isHero,
    url: fileUrl(m.filePath),
    posterUrl: fileUrl(m.posterPath),
    createdAt: m.createdAt,
  };
}

/**
 * What is ahead for one vehicle, in date order: Pulse dates, confirmed appointments and the owner's
 * own reminders. An item known only by distance is not given a made-up date, so it is not here.
 */
async function calendarItems(customerId: string, vehicle: { id: string }, events: MaintenanceEvent[]) {
  const [bookings, reminders] = await Promise.all([
    prisma.booking.findMany({
      where: { customerId, vehicleId: vehicle.id, status: "CONFIRMED" },
      include: { service: true, partner: { select: { businessName: true, businessNameAr: true } } },
    }),
    prisma.personalReminder.findMany({ where: { customerId, vehicleId: vehicle.id, status: "ACTIVE" } }),
  ]);
  return [
    ...events
      .filter((e) => e.dueDate && ["UPCOMING", "ACTION_REQUIRED"].includes(e.status))
      .map((e) => ({ kind: "PULSE", id: e.id, category: e.category, title: e.title, titleAr: e.titleAr, at: e.dueDate!, hasTime: false, by: null as string | null, byAr: null as string | null })),
    ...bookings.flatMap((b) => {
      const at = bookingStart(b);
      return at
        ? [{ kind: "BOOKING", id: b.id, category: "CARE", title: b.service.name, titleAr: b.service.nameAr, at, hasTime: true, by: b.partner.businessName as string | null, byAr: b.partner.businessNameAr }]
        : [];
    }),
    ...reminders.map((r) => ({ kind: "PERSONAL", id: r.id, category: "OWNERSHIP", title: r.title, titleAr: r.title as string | null, at: r.dueAt, hasTime: true, by: null, byAr: null })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));
}

export async function garageRoutes(app: FastifyInstance) {
  // ---------- Garage ----------

  app.get("/garage", customer, async (request) => {
    const customerId = request.user.customerId!;
    const links = await prisma.vehicleOwnership.findMany({
      where: { customerId, ownershipStatus: "ACTIVE" },
      orderBy: { linkedAt: "asc" },
      select: { vehicleId: true },
    });
    for (const link of links) await syncPulse(link.vehicleId);

    const [owner, settings, vehicles, conflicts] = await Promise.all([
      prisma.customer.findUnique({ where: { id: customerId }, include: { user: { select: { name: true } } } }),
      getSettings(),
      prisma.vehicle.findMany({
        where: { id: { in: links.map((l) => l.vehicleId) } },
        include: {
          media: { where: { isPublished: true }, orderBy: [{ isHero: "desc" }, { displayOrder: "asc" }] },
          coverageItems: { where: { archivedAt: null } },
          maintenanceEvents: { where: { status: { in: ["UPCOMING", "ACTION_REQUIRED"] } } },
        },
      }),
      prisma.mileageReading.findMany({
        where: { vehicleId: { in: links.map((l) => l.vehicleId) }, status: "CONFLICT" },
        select: { vehicleId: true },
      }),
    ]);

    const byId = new Map(vehicles.map((v) => [v.id, v]));
    return {
      ownerName: owner?.user.name ?? "",
      privilegesEnabled: settings.privilegesEnabled,
      vehicles: links.map((link) => {
        const v = byId.get(link.vehicleId)!;
        const events = openEventsByUrgency(v.maintenanceEvents, v.mileage);
        const supportEnds = v.signatureHandoverAt
          ? new Date(v.signatureHandoverAt.getTime() + settings.firstChapterDays * DAY)
          : null;
        const media = v.media.map(mediaView);
        return {
          id: v.id,
          sterzoId: v.sterzoId,
          make: v.make,
          model: v.model,
          year: v.year,
          color: v.color,
          mileage: v.mileage,
          mileageUpdatedAt: v.mileageUpdatedAt,
          status: garageStatus(v, v.maintenanceEvents, conflicts.some((c) => c.vehicleId === v.id)),
          nextEvent: events[0] ? describeEvent(events[0], v.mileage) : null,
          photos: media.filter((m) => m.mediaType === "IMAGE" && m.category !== "INSPECTION"),
          film: media.find((m) => m.mediaType === "VIDEO") ?? null,
          firstChapter: supportEnds ? { endsAt: supportEnds, daysLeft: Math.max(0, daysUntil(supportEnds) ?? 0) } : null,
        };
      }),
    };
  });

  // ---------- Logbook ----------

  app.get("/vehicles/:id/logbook", customer, async (request) => {
    const { id } = request.params as { id: string };
    await ownedVehicle(request.user.customerId, id);
    const vehicle = await prisma.vehicle.findUniqueOrThrow({
      where: { id },
      include: {
        media: { where: { isPublished: true }, orderBy: [{ isHero: "desc" }, { displayOrder: "asc" }] },
        logbookRecords: { orderBy: { recordDate: "desc" } },
        mileageReadings: { orderBy: { recordedAt: "desc" }, take: 50 },
        coverageItems: { where: { archivedAt: null } },
        ownerships: { orderBy: { linkedAt: "asc" } },
      },
    });

    // Records a previous owner submitted stay with the vehicle, but not their private notes.
    const mine = request.user.customerId;
    const records = vehicle.logbookRecords
      .filter((r) => r.customerId === mine || r.verificationStatus === "VERIFIED")
      .map((r) => {
        const own = r.customerId === mine || r.sourceType === "STERZO";
        return {
          id: r.id,
          recordType: r.recordType,
          recordDate: r.recordDate,
          mileage: r.mileage,
          providerName: r.providerName,
          notes: own ? r.notes : null,
          amountEgp: own ? r.amountEgp : null,
          sourceType: r.sourceType,
          state: r.verificationStatus,
          reviewerNotes: r.customerId === mine ? r.reviewerNotes : null,
          documentUrl: own ? fileUrl(r.documentPath) : null,
          photos: own ? (JSON.parse(r.photosJson || "[]") as string[]).map(fileUrl) : [],
        };
      });

    const counted = records.filter((r) => r.state !== "DRAFT");
    const documents = [
      ...records
        .filter((r) => r.documentUrl)
        .map((r) => ({
          id: r.id,
          kind: r.sourceType === "STERZO" ? "REPORT" : "INVOICE",
          title: r.recordType,
          titleAr: null as string | null,
          date: r.recordDate as Date | null,
          url: r.documentUrl,
          state: r.state,
        })),
      ...vehicle.coverageItems
        .filter((c) => c.documentPath)
        .map((c) => ({
          id: c.id,
          kind: "WARRANTY",
          title: c.title,
          titleAr: c.titleAr,
          date: c.startDate,
          url: fileUrl(c.documentPath),
          state: c.isVerified ? "VERIFIED" : "SUBMITTED",
        })),
    ];

    return {
      vehicle: {
        id: vehicle.id,
        sterzoId: vehicle.sterzoId,
        vin: vehicle.vin,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        color: vehicle.color,
        plateNumber: vehicle.plateNumber,
        mileage: vehicle.mileage,
        mileageUpdatedAt: vehicle.mileageUpdatedAt,
        handoverAt: vehicle.signatureHandoverAt,
      },
      summary: {
        records: counted.length,
        verified: counted.filter((r) => r.state === "VERIFIED").length,
        allVerified: counted.length > 0 && counted.every((r) => r.state === "VERIFIED"),
      },
      chapters: CHAPTERS.map(([code, key, title, titleAr, subtitle, subtitleAr]) => ({ code, key, title, titleAr, subtitle, subtitleAr })),
      specifications: parse(vehicle.specificationsJson),
      blueprint: parse(vehicle.blueprintJson),
      about: parse(vehicle.aboutJson),
      engineering: parse(vehicle.engineeringJson),
      inspection: parse(vehicle.inspectionJson),
      diagnostic: parse(vehicle.diagnosticBaselineJson),
      records,
      mileage: vehicle.mileageReadings.map((m) => ({
        id: m.id,
        value: m.value,
        source: m.source,
        status: m.status,
        recordedAt: m.recordedAt,
      })),
      documents,
      gallery: vehicle.media.map(mediaView),
      chain: vehicle.ownerships.map((o, i) => ({
        period: i + 1,
        startedAt: o.linkedAt,
        endedAt: o.unlinkedAt,
        active: o.ownershipStatus === "ACTIVE",
        isYou: o.customerId === mine,
      })),
      recordCreatedAt: vehicle.createdAt,
    };
  });

  app.post("/vehicles/:id/logbook/records", customer, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.user.userId;
    const vehicle = await ownedVehicle(request.user.customerId, id);
    const body = z
      .object({
        recordType: z.string().trim().min(2).max(80),
        recordDate: z.coerce.date().max(new Date(Date.now() + DAY), "The date cannot be in the future"),
        mileage: z.number().int().min(0).max(2_000_000).optional(),
        providerName: z.string().trim().min(2).max(120),
        notes: z.string().trim().max(1000).optional(),
        documentPath: z.string().optional(),
        photos: z.array(z.string()).max(8).default([]),
        submitNow: z.boolean().default(true),
      })
      .parse(request.body);
    [body.documentPath, ...body.photos].forEach((p) => assertOwnUpload(p, userId));

    // Only a recent record says anything about today's odometer.
    if (body.submitNow && body.mileage !== undefined && Date.now() - body.recordDate.getTime() < 2 * DAY) {
      await recordMileage(prisma, { vehicleId: id, value: body.mileage, source: "OWNER", userId });
    }
    const service = await prisma.serviceCatalog.findFirst({ where: { OR: [{ name: body.recordType }, { nameAr: body.recordType }] } });
    // The app's short names for the same work.
    const serviceKey = service?.routeKey ?? (["Routine maintenance", "Oil service"].includes(body.recordType) ? "ROUTINE" : null);
    const record = await prisma.logbookRecord.create({
      data: {
        vehicleId: id,
        customerId: request.user.customerId!,
        recordType: body.recordType,
        serviceKey,
        recordDate: body.recordDate,
        mileage: body.mileage ?? vehicle.mileage,
        providerName: body.providerName,
        notes: body.notes,
        documentPath: body.documentPath,
        photosJson: JSON.stringify(body.photos),
        sourceType: "OWNER",
        verificationStatus: body.submitNow ? "SUBMITTED" : "DRAFT",
      },
    });
    await syncPulse(id);
    realtimeHub.publish({ type: "logbook.updated", targetRoles: ["ADMIN"], payload: { vehicleId: id } });
    return reply.code(201).send({ id: record.id, state: record.verificationStatus });
  });

  app.post("/logbook/records/:recordId/submit", customer, async (request) => {
    const { recordId } = request.params as { recordId: string };
    const body = z.object({ notes: z.string().trim().max(1000).optional(), documentPath: z.string().optional() }).parse(request.body ?? {});
    assertOwnUpload(body.documentPath, request.user.userId);
    const updated = await prisma.logbookRecord.updateMany({
      where: {
        id: recordId,
        customerId: request.user.customerId,
        sourceType: "OWNER",
        verificationStatus: { in: ["DRAFT", "NEEDS_UPDATE"] },
      },
      data: { ...body, verificationStatus: "SUBMITTED" },
    });
    if (updated.count === 0) notFound("Record");
    return { success: true };
  });

  // ---------- Mileage ----------

  const submitMileage = async (
    request: { user: { customerId?: string; userId: string } },
    vehicleId: string,
    value: number,
    idempotencyKey?: string
  ) => {
    await ownedVehicle(request.user.customerId, vehicleId);
    const reading = await prisma.$transaction((tx) =>
      recordMileage(tx, { vehicleId, value, source: "OWNER", userId: request.user.userId, idempotencyKey })
    );
    if (reading.status === "ACCEPTED") await syncPulse(vehicleId);
    const vehicle = await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicleId } });
    return { status: reading.status, submitted: reading.value, mileage: vehicle.mileage, mileageUpdatedAt: vehicle.mileageUpdatedAt };
  };
  const mileageBody = z.object({
    mileage: z.number().int().min(1).max(2_000_000),
    idempotencyKey: z.string().min(8).max(80).optional(),
  });

  app.post("/vehicles/:id/mileage", customer, async (request) => {
    const { id } = request.params as { id: string };
    const body = mileageBody.parse(request.body);
    return submitMileage(request, id, body.mileage, body.idempotencyKey);
  });

  // ---------- Pulse ----------

  app.get("/vehicles/:id/pulse", customer, async (request) => {
    const { id } = request.params as { id: string };
    await ownedVehicle(request.user.customerId, id);
    await syncPulse(id);
    const vehicle = await prisma.vehicle.findUniqueOrThrow({
      where: { id },
      include: {
        maintenanceEvents: { orderBy: { updatedAt: "desc" }, take: 60 },
        coverageItems: { where: { archivedAt: null } },
        logbookRecords: { where: { verificationStatus: "VERIFIED" }, orderBy: { recordDate: "desc" }, take: 10 },
        mileageReadings: { where: { status: "ACCEPTED" }, orderBy: { recordedAt: "desc" }, take: 1 },
      },
    });
    const conflict = await prisma.mileageReading.findFirst({
      where: { vehicleId: id, status: "CONFLICT" },
      orderBy: { recordedAt: "desc" },
    });
    const calendar = await calendarItems(request.user.customerId!, vehicle, vehicle.maintenanceEvents);
    const open = openEventsByUrgency(vehicle.maintenanceEvents, vehicle.mileage).map((e) => describeEvent(e, vehicle.mileage));
    const done = vehicle.maintenanceEvents.filter((e) => e.status === "COMPLETED" && !/^(chk|info)_/.test(e.id));

    const recent = [
      ...vehicle.logbookRecords.map((r) => ({
        kind: "RECORD",
        id: r.id,
        category: "CARE",
        title: r.recordType,
        titleAr: null as string | null,
        date: r.recordDate,
        mileage: r.mileage as number | null,
        providerName: r.providerName as string | null,
      })),
      ...done.map((e) => ({
        kind: "EVENT",
        id: e.id,
        category: e.category,
        title: e.title,
        titleAr: e.titleAr,
        date: e.completedAt ?? e.updatedAt,
        mileage: null,
        providerName: null,
      })),
      ...vehicle.mileageReadings.map((m) => ({
        kind: "MILEAGE",
        id: m.id,
        category: "OWNERSHIP",
        title: "Mileage updated",
        titleAr: "تم تحديث العداد",
        date: m.recordedAt,
        mileage: m.value,
        providerName: null,
      })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());

    const status = garageStatus(vehicle, vehicle.maintenanceEvents, conflict !== null);
    return {
      vehicle: { id, make: vehicle.make, model: vehicle.model, year: vehicle.year, sterzoId: vehicle.sterzoId },
      mileage: vehicle.mileage,
      mileageUpdatedAt: vehicle.mileageUpdatedAt,
      mileageConflict: conflict ? { value: conflict.value, recordedAt: conflict.recordedAt } : null,
      status,
      topEvent: open[0] ?? null,
      open,
      calendar,
      recent: recent.slice(0, 20),
    };
  });

  app.get("/pulse/events/:eventId", customer, async (request) => {
    const { eventId } = request.params as { eventId: string };
    const event = (await prisma.maintenanceEvent.findUnique({ where: { id: eventId } })) ?? notFound("Event");
    const vehicle = await ownedVehicle(request.user.customerId, event.vehicleId);
    const last = await prisma.logbookRecord.findFirst({
      where: {
        vehicleId: vehicle.id,
        verificationStatus: "VERIFIED",
        ...(event.serviceKey ? { serviceKey: event.serviceKey } : { recordType: { contains: event.title.split(" ")[0], mode: "insensitive" } }),
      },
      orderBy: { recordDate: "desc" },
    });
    const coverageId = event.id.startsWith("cov_") ? event.id.split("_")[1] : null;
    return {
      ...describeEvent(event, vehicle.mileage),
      vehicle: { id: vehicle.id, make: vehicle.make, model: vehicle.model, year: vehicle.year },
      mileage: vehicle.mileage,
      mileageUpdatedAt: vehicle.mileageUpdatedAt,
      lastRecord: last ? { id: last.id, recordType: last.recordType, recordDate: last.recordDate, mileage: last.mileage } : null,
      coverageId,
    };
  });

  app.patch("/pulse/events/:eventId", customer, async (request) => {
    const { eventId } = request.params as { eventId: string };
    z.object({ status: z.literal("DISMISSED") }).parse(request.body);
    const event = (await prisma.maintenanceEvent.findUnique({ where: { id: eventId } })) ?? notFound("Event");
    await ownedVehicle(request.user.customerId, event.vehicleId);
    // Hiding an optional suggestion is fine. Care and coverage close when the record says so.
    if (event.category !== "OPPORTUNITY") {
      fail(400, "CANNOT_DISMISS", "This item closes when its record is updated", "يُغلق هذا التنبيه عند تحديث السجل الخاص به");
    }
    await prisma.maintenanceEvent.update({ where: { id: eventId }, data: { status: "DISMISSED" } });
    await resolveActions(eventId);
    return { success: true };
  });

  app.post("/vehicles/:id/check-in", customer, async (request) => {
    const { id } = request.params as { id: string };
    const body = mileageBody.extend({ hadService: z.boolean(), note: z.string().trim().max(500).optional() }).parse(request.body);
    const result = await submitMileage(request, id, body.mileage, body.idempotencyKey);
    if (body.note) {
      await prisma.supportRequest.create({
        data: {
          reference: reference("SUP"),
          type: "SUPPORT",
          userId: request.user.userId,
          subjectId: id,
          message: `Check-in note: ${body.note}`,
        },
      });
    }
    return { ...result, needsRecord: body.hadService };
  });

  // ---------- Warranty Wallet ----------

  app.get("/vehicles/:id/coverage", customer, async (request) => {
    const { id } = request.params as { id: string };
    const vehicle = await ownedVehicle(request.user.customerId, id);
    const items = await prisma.coverageItem.findMany({ where: { vehicleId: id, archivedAt: null } });
    const order = { EXPIRING_SOON: 0, NEEDS_UPDATE: 1, ACTIVE: 2, UNKNOWN: 3, EXPIRED: 4 };
    return {
      vehicle: { id, make: vehicle.make, model: vehicle.model, year: vehicle.year },
      items: items
        .map(({ documentPath, sourceKey: _sourceKey, ...item }) => ({
          ...item,
          state: coverageState({ ...item, documentPath, sourceKey: null }, vehicle.mileage),
          documentUrl: fileUrl(documentPath),
        }))
        .sort(
          (a, b) =>
            order[a.state] - order[b.state] || (a.expiryDate?.getTime() ?? Infinity) - (b.expiryDate?.getTime() ?? Infinity)
        ),
    };
  });

  app.post("/coverage/:itemId/update-request", customer, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const body = z.object({ message: z.string().trim().min(3).max(1000), documentPath: z.string().optional() }).parse(request.body);
    assertOwnUpload(body.documentPath, request.user.userId);
    const item = (await prisma.coverageItem.findUnique({ where: { id: itemId } })) ?? notFound("Coverage item");
    const vehicle = await ownedVehicle(request.user.customerId, item.vehicleId);
    const created = await prisma.supportRequest.create({
      data: {
        reference: reference("SUP"),
        type: "COVERAGE_UPDATE",
        userId: request.user.userId,
        subjectId: itemId,
        message: body.documentPath ? `${body.message}\n[file] ${body.documentPath}` : body.message,
      },
    });
    await notifyAdmins({
      type: "SUPPORT_REQUEST",
      title: "Coverage update requested",
      titleAr: "طلب تحديث تغطية",
      body: `${item.title} on ${vehicle.sterzoId}`,
      bodyAr: `${item.titleAr ?? item.title} للسيارة ${vehicle.sterzoId}`,
      deepLink: "/customers?tab=requests",
      referenceId: created.id,
    });
    return reply.code(201).send({ reference: created.reference });
  });

  // ---------- Owner's Edition ----------

  app.get("/vehicles/:id/edition", customer, async (request) => {
    const { id } = request.params as { id: string };
    const v = await ownedVehicle(request.user.customerId, id);
    const articles = await prisma.ownersEditionArticle.findMany({
      where: {
        status: "PUBLISHED",
        AND: [
          { OR: [{ make: null }, { make: { equals: v.make, mode: "insensitive" } }] },
          { OR: [{ yearFrom: null }, { yearFrom: { lte: v.year } }] },
          { OR: [{ yearTo: null }, { yearTo: { gte: v.year } }] },
        ],
      },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });
    return {
      vehicle: { id, make: v.make, model: v.model, year: v.year },
      items: articles
        .filter((a) => !a.model || v.model.toLowerCase().includes(a.model.toLowerCase()))
        .map(({ blocksJson, videoPath, ...a }) => ({
          ...a,
          videoUrl: fileUrl(videoPath),
          blocks: (JSON.parse(blocksJson) as Array<{ path?: string }>).map((b) => (b.path ? { ...b, url: fileUrl(b.path) } : b)),
        })),
    };
  });
}
