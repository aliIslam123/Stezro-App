import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { realtimeHub } from "../lib/realtime.js";

const LOGBOOK_CHAPTERS = [
  { key: "01_OVERVIEW", code: "01", title: "Overview", titleAr: "نظرة عامة" },
  { key: "02_IDENTITY", code: "02", title: "Vehicle Identity", titleAr: "هوية السيارة" },
  { key: "03_BLUEPRINT", code: "03", title: "Vehicle Blueprint", titleAr: "المخطط الهندسي" },
  { key: "04_MODEL", code: "04", title: "About This Model", titleAr: "عن هذا الطراز" },
  { key: "05_ENGINEERING", code: "05", title: "Engineering Highlights", titleAr: "أبرز المواصفات الهندسية" },
  { key: "06_INSPECTION", code: "06", title: "Initial Inspection", titleAr: "الفحص المبدئي" },
  { key: "07_BASELINE", code: "07", title: "Diagnostic Baseline", titleAr: "الخط المرجعي للتشخيص" },
  { key: "08_RECORDS", code: "08", title: "Records & Timeline", titleAr: "السجلات والجدول الزمني" },
  { key: "09_DOCUMENTS", code: "09", title: "Documents", titleAr: "المستندات" },
  { key: "10_GALLERY", code: "10", title: "Gallery", titleAr: "معرض الصور" },
  { key: "11_BRIEFS", code: "11", title: "Ownership Brief Pack", titleAr: "ملف إرشادات الملكية" },
  { key: "12_CHAIN", code: "12", title: "Chain Record", titleAr: "سجل التسلسل" },
];

async function assertCustomerVehicleOwnership(customerId: string, vehicleId: string) {
  const ownership = await prisma.vehicleOwnership.findFirst({
    where: { customerId, vehicleId, ownershipStatus: "ACTIVE" },
    include: { vehicle: true },
  });
  return ownership?.vehicle ?? null;
}

export async function garageRoutes(app: FastifyInstance) {
  // 1. Customer Garage Home
  app.get("/garage", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const customerId = request.user.customerId;
    if (!customerId) return reply.code(403).send({ error: "CUSTOMER_REQUIRED" });

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: { user: { select: { name: true, phone: true } } },
    });

    const ownerships = await prisma.vehicleOwnership.findMany({
      where: { customerId, ownershipStatus: "ACTIVE" },
      include: {
        vehicle: {
          include: {
            media: { orderBy: { displayOrder: "asc" } },
            maintenanceEvents: {
              where: { status: { in: ["UPCOMING", "ACTION_REQUIRED"] } },
              orderBy: [{ status: "asc" }, { dueDate: "asc" }],
            },
          },
        },
      },
      orderBy: { linkedAt: "asc" },
    });

    const vehicles = ownerships.map((o) => {
      const v = o.vehicle;
      const actionRequiredCount = v.maintenanceEvents.filter((e) => e.status === "ACTION_REQUIRED").length;
      const nextEvent = v.maintenanceEvents[0] ?? null;
      return {
        id: v.id,
        sterzoId: v.sterzoId,
        make: v.make,
        model: v.model,
        year: v.year,
        color: v.color,
        plateNumber: v.plateNumber,
        mileage: v.mileage,
        status: v.status,
        verifiedStatusLabel:
          actionRequiredCount > 0 ? `${actionRequiredCount} ITEM${actionRequiredCount > 1 ? "S" : ""} NEEDS ATTENTION` : "EVERYTHING IS IN ORDER",
        actionRequiredCount,
        nextRelevantEvent: nextEvent,
        media: v.media,
      };
    });

    return {
      ownerName: customer?.user.name ?? "STERZO OWNER",
      pointsBalance: customer?.pointsBalance ?? 0,
      vehicles,
    };
  });

  // 2. Single Vehicle Detail (Customer ownership enforced)
  app.get("/vehicles/:id", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    if (request.user.accountType === "CUSTOMER") {
      const owned = await assertCustomerVehicleOwnership(request.user.customerId!, id);
      if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });
    }

    const vehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        media: { orderBy: { displayOrder: "asc" } },
        ownerships: { include: { customer: { include: { user: { select: { name: true, phone: true } } } } } },
      },
    });
    if (!vehicle) return reply.code(404).send({ error: "VEHICLE_NOT_FOUND" });

    return vehicle;
  });

  // 3. Sterzo Logbook (12 Chapters + Timeline Records)
  app.get("/vehicles/:id/logbook", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    if (request.user.accountType === "CUSTOMER") {
      const owned = await assertCustomerVehicleOwnership(request.user.customerId!, id);
      if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });
    }

    const vehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        media: { orderBy: { displayOrder: "asc" } },
        logbookRecords: { orderBy: { recordDate: "desc" } },
        ownerships: { orderBy: { linkedAt: "asc" } },
      },
    });
    if (!vehicle) return reply.code(404).send({ error: "VEHICLE_NOT_FOUND" });

    const verifiedCount = vehicle.logbookRecords.filter((r) => r.verificationStatus === "VERIFIED").length;

    return {
      vehicle: {
        id: vehicle.id,
        sterzoId: vehicle.sterzoId,
        vin: vehicle.vin,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        color: vehicle.color,
        mileage: vehicle.mileage,
      },
      chapterCount: LOGBOOK_CHAPTERS.length,
      verifiedRecordsCount: verifiedCount,
      chapters: LOGBOOK_CHAPTERS.map((ch) => ({
        ...ch,
        data:
          ch.key === "02_IDENTITY"
            ? JSON.parse(vehicle.specificationsJson || "{}")
            : ch.key === "03_BLUEPRINT"
              ? JSON.parse(vehicle.blueprintJson || "{}")
              : ch.key === "06_INSPECTION"
                ? JSON.parse(vehicle.inspectionJson || "{}")
                : ch.key === "07_BASELINE"
                  ? JSON.parse(vehicle.diagnosticBaselineJson || "{}")
                  : ch.key === "10_GALLERY"
                    ? vehicle.media
                    : ch.key === "12_CHAIN"
                      ? vehicle.ownerships
                      : null,
      })),
      records: vehicle.logbookRecords.map((r) => ({
        ...r,
        photos: JSON.parse(r.photosJson || "[]"),
      })),
    };
  });

  // 4. Add to Logbook
  app.post("/vehicles/:id/logbook/records", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const customerId = request.user.customerId!;
    const owned = await assertCustomerVehicleOwnership(customerId, id);
    if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });

    const body = z
      .object({
        recordType: z.string().min(2),
        recordDate: z.string(),
        mileage: z.number().int().min(0),
        providerName: z.string().min(2),
        notes: z.string().optional(),
        documentPath: z.string().optional(),
        photos: z.array(z.string()).default([]),
        submitNow: z.boolean().default(true),
      })
      .parse(request.body);

    const record = await prisma.logbookRecord.create({
      data: {
        vehicleId: id,
        customerId,
        chapter: "08_RECORDS",
        recordType: body.recordType,
        recordDate: new Date(body.recordDate),
        mileage: body.mileage,
        providerName: body.providerName,
        notes: body.notes,
        documentPath: body.documentPath,
        photosJson: JSON.stringify(body.photos),
        verificationStatus: body.submitNow ? "SUBMITTED" : "DRAFT",
      },
    });

    if (body.mileage > owned.mileage) {
      await prisma.vehicle.update({
        where: { id },
        data: { mileage: body.mileage },
      });
    }

    realtimeHub.publish({
      type: "logbook.updated",
      targetRoles: ["ADMIN"],
      targetUserIds: [request.user.userId],
      payload: { vehicleId: id, record },
    });

    return reply.code(201).send(record);
  });

  // 5. Sterzo Pulse (Proactive Ownership Layer — 5 Systems)
  app.get("/vehicles/:id/pulse", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (request.user.accountType === "CUSTOMER") {
      const owned = await assertCustomerVehicleOwnership(request.user.customerId!, id);
      if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });
    }

    const vehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        maintenanceEvents: { orderBy: { dueDate: "asc" } },
        logbookRecords: {
          where: { verificationStatus: "VERIFIED" },
          orderBy: { recordDate: "desc" },
          take: 1,
        },
      },
    });
    if (!vehicle) return reply.code(404).send({ error: "VEHICLE_NOT_FOUND" });

    const attentionCount = vehicle.maintenanceEvents.filter((e) => e.status === "ACTION_REQUIRED").length;

    return {
      vehicleId: vehicle.id,
      sterzoId: vehicle.sterzoId,
      mileage: vehicle.mileage,
      stateSummary:
        attentionCount === 0
          ? "Nothing needs your attention."
          : `${attentionCount} item${attentionCount > 1 ? "s" : ""} needs your attention.`,
      attentionCount,
      latestVerifiedEvent: vehicle.logbookRecords[0] ?? null,
      warrantyExpiresAt: vehicle.warrantyExpiresAt,
      insuranceExpiresAt: vehicle.insuranceExpiresAt,
      events: vehicle.maintenanceEvents,
    };
  });

  // 6. Update Mileage Pulse
  app.post("/vehicles/:id/pulse/mileage", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const owned = await assertCustomerVehicleOwnership(request.user.customerId!, id);
    if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });

    const body = z.object({ mileage: z.number().int().min(owned.mileage) }).parse(request.body);

    const updated = await prisma.vehicle.update({
      where: { id },
      data: { mileage: body.mileage },
    });

    // Check if any mileage-based maintenance event is now due
    await prisma.maintenanceEvent.updateMany({
      where: {
        vehicleId: id,
        status: "UPCOMING",
        dueMileage: { lte: body.mileage },
      },
      data: { status: "ACTION_REQUIRED" },
    });

    return { vehicleId: updated.id, mileage: updated.mileage };
  });

  // 7. Complete Pulse Check-In / Preservation Item
  app.patch("/vehicles/:id/pulse/events/:eventId", { preHandler: [requireRole("CUSTOMER", "ADMIN")] }, async (request, reply) => {
    const { id, eventId } = request.params as { id: string; eventId: string };
    if (request.user.accountType === "CUSTOMER") {
      const owned = await assertCustomerVehicleOwnership(request.user.customerId!, id);
      if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });
    }

    const body = z.object({ status: z.enum(["COMPLETED", "DISMISSED"]) }).parse(request.body);

    const event = await prisma.maintenanceEvent.update({
      where: { id: eventId },
      data: {
        status: body.status,
        completedAt: body.status === "COMPLETED" ? new Date() : null,
      },
    });

    return event;
  });
}
