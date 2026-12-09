import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { realtimeHub } from "../lib/realtime.js";

export async function roadsideRoutes(app: FastifyInstance) {
  app.post("/roadside", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const customerId = request.user.customerId!;
    const body = z
      .object({
        vehicleId: z.string(),
        partnerId: z.string(),
        assistanceType: z.enum([
          "SAFE_TOW",
          "JUMP_START",
          "FLAT_TYRE",
          "BATTERY_EMERGENCY",
          "FUEL_SUPPORT",
          "ACCIDENT_FIRST_STEP",
        ]),
        latitude: z.number().optional(),
        longitude: z.number().optional(),
        addressText: z.string().optional(),
        notes: z.string().optional(),
      })
      .parse(request.body);

    const owned = await prisma.vehicleOwnership.findFirst({
      where: { customerId, vehicleId: body.vehicleId, ownershipStatus: "ACTIVE" },
    });
    if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });

    const partner = await prisma.partner.findUnique({ where: { id: body.partnerId } });
    if (!partner || partner.status !== "ACTIVE") {
      return reply.code(404).send({ error: "PARTNER_NOT_FOUND" });
    }

    const reqRecord = await prisma.roadsideRequest.create({
      data: {
        reference: `STZ-RS-${Date.now().toString().slice(-6)}`,
        customerId,
        vehicleId: body.vehicleId,
        partnerId: body.partnerId,
        assistanceType: body.assistanceType,
        latitude: body.latitude,
        longitude: body.longitude,
        addressText: body.addressText,
        notes: body.notes,
        status: "SUBMITTED",
      },
      include: { vehicle: true, partner: true },
    });

    await createNotification({
      userId: partner.userId,
      type: "ROADSIDE_SUBMITTED",
      title: "Urgent Roadside Assistance Request",
      titleAr: "طلب مساعدة على الطريق",
      body: `${body.assistanceType.replaceAll("_", " ")} requested for ${reqRecord.vehicle.make} ${reqRecord.vehicle.model}.`,
      deepLink: `/roadside/${reqRecord.id}`,
      referenceId: reqRecord.id,
    });

    realtimeHub.publish({
      type: "roadside.updated",
      targetPartnerId: partner.id,
      targetRoles: ["ADMIN", "PARTNER"],
      payload: { roadsideRequest: reqRecord },
    });

    return reply.code(201).send(reqRecord);
  });

  app.get("/roadside", { preHandler: [authenticate] }, async (request) => {
    const where: Record<string, unknown> = {};
    if (request.user.accountType === "CUSTOMER") where.customerId = request.user.customerId;
    if (request.user.accountType === "PARTNER") where.partnerId = request.user.partnerId;

    const items = await prisma.roadsideRequest.findMany({
      where,
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true, plateNumber: true } },
        partner: { select: { id: true, businessName: true, phone: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return { items };
  });

  app.patch("/roadside/:id/status", { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        status: z.enum(["ACCEPTED", "REJECTED", "DISPATCHED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
      })
      .parse(request.body);

    const existing = await prisma.roadsideRequest.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });

    if (request.user.accountType === "CUSTOMER" && (existing.customerId !== request.user.customerId || body.status !== "CANCELLED")) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }
    if (request.user.accountType === "PARTNER" && existing.partnerId !== request.user.partnerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const updated = await prisma.roadsideRequest.update({
      where: { id },
      data: { status: body.status },
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: `ROADSIDE_${body.status}`,
      entityType: "RoadsideRequest",
      entityId: id,
      beforeData: { status: existing.status },
      afterData: { status: body.status },
    });

    await createNotification({
      userId: existing.customer.userId,
      type: "ROADSIDE_UPDATED",
      title: `Roadside Status: ${body.status}`,
      body: `Your roadside request ${existing.reference} is now ${body.status.replaceAll("_", " ")}.`,
      deepLink: "sterzo://access/roadside",
      referenceId: id,
    });

    realtimeHub.publish({
      type: "roadside.updated",
      targetPartnerId: existing.partnerId,
      targetUserIds: [existing.customer.userId],
      targetRoles: ["ADMIN", "PARTNER", "CUSTOMER"],
      payload: { roadsideRequest: updated },
    });

    return updated;
  });
}
