import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { realtimeHub } from "../lib/realtime.js";

const ALLOWED_TRANSITIONS: Record<string, Record<string, string[]>> = {
  CUSTOMER: {
    PENDING_PARTNER_CONFIRMATION: ["CANCELLED"],
    CONFIRMED: ["CANCELLED"],
    RESCHEDULE_REQUESTED: ["CANCELLED", "PENDING_PARTNER_CONFIRMATION"],
  },
  PARTNER: {
    PENDING_PARTNER_CONFIRMATION: ["CONFIRMED", "REJECTED", "RESCHEDULE_REQUESTED"],
    CONFIRMED: ["IN_PROGRESS", "CANCELLED", "NO_SHOW"],
    RESCHEDULE_REQUESTED: ["CONFIRMED", "REJECTED", "CANCELLED"],
    IN_PROGRESS: ["COMPLETED"],
  },
  ADMIN: {
    PENDING_PARTNER_CONFIRMATION: ["CONFIRMED", "REJECTED", "RESCHEDULE_REQUESTED", "CANCELLED"],
    CONFIRMED: ["IN_PROGRESS", "RESCHEDULE_REQUESTED", "CANCELLED", "NO_SHOW"],
    RESCHEDULE_REQUESTED: ["CONFIRMED", "CANCELLED"],
    IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  },
};

export async function bookingRoutes(app: FastifyInstance) {
  // 1. Service Catalog
  app.get("/services", async (request) => {
    const { category } = request.query as { category?: string };
    const services = await prisma.serviceCatalog.findMany({
      where: {
        activeStatus: true,
        ...(category ? { category } : {}),
      },
      orderBy: { name: "asc" },
    });
    return { items: services };
  });

  // 2. Partner Discovery
  app.get("/partners", async (request) => {
    const { category, serviceId, city } = request.query as { category?: string; serviceId?: string; city?: string };
    const partners = await prisma.partner.findMany({
      where: {
        status: "ACTIVE",
        ...(category ? { category } : {}),
        ...(serviceId ? { partnerServices: { some: { serviceId, activeStatus: true } } } : {}),
        ...(city ? { branches: { some: { city, status: "ACTIVE" } } } : {}),
      },
      include: {
        branches: { where: { status: "ACTIVE" } },
        partnerServices: { where: { activeStatus: true }, include: { service: true } },
      },
      orderBy: [{ isSterzoSelect: "desc" }, { businessName: "asc" }],
    });
    return { items: partners };
  });

  // 3. Available Slots for a Branch & Date
  app.get("/availability/slots", async (request, reply) => {
    const { branchId, date } = request.query as { branchId?: string; date?: string };
    if (!branchId || !date) {
      return reply.code(400).send({ error: "MISSING_PARAMS", message: "branchId and date (YYYY-MM-DD) are required" });
    }

    const blocked = await prisma.partnerBlockedDate.findUnique({
      where: { branchId_blockedDate: { branchId, blockedDate: date } },
    });
    if (blocked) {
      return { items: [], blocked: true, reason: blocked.reason };
    }

    const slots = await prisma.bookingSlot.findMany({
      where: {
        branchId,
        slotDate: date,
        status: "AVAILABLE",
      },
      orderBy: { startTime: "asc" },
    });

    const available = slots.filter((s) => s.reservedCount < s.capacity);
    return { items: available, blocked: false };
  });

  // 4. Create Booking (Atomic Slot Reservation + Idempotency)
  app.post("/bookings", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const customerId = request.user.customerId!;
    const body = z
      .object({
        vehicleId: z.string(),
        partnerId: z.string(),
        branchId: z.string(),
        serviceId: z.string(),
        slotId: z.string(),
        notes: z.string().optional(),
        idempotencyKey: z.string().optional(),
      })
      .parse(request.body);

    if (body.idempotencyKey) {
      const existing = await prisma.booking.findUnique({
        where: { idempotencyKey: body.idempotencyKey },
      });
      if (existing) {
        return reply.code(200).send(existing);
      }
    }

    // Verify customer owns the vehicle
    const ownership = await prisma.vehicleOwnership.findFirst({
      where: { customerId, vehicleId: body.vehicleId, ownershipStatus: "ACTIVE" },
      include: { vehicle: true },
    });
    if (!ownership) {
      return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED", message: "Vehicle is not linked to your account" });
    }

    try {
      const booking = await prisma.$transaction(async (tx) => {
        const slot = await tx.bookingSlot.findUnique({ where: { id: body.slotId } });
        if (!slot || slot.branchId !== body.branchId || slot.partnerId !== body.partnerId) {
          throw { status: 404, error: "SLOT_NOT_FOUND", message: "Selected slot does not exist for this branch" };
        }
        if (slot.status !== "AVAILABLE" || slot.reservedCount >= slot.capacity) {
          throw { status: 409, error: "SLOT_UNAVAILABLE", message: "Selected appointment slot is no longer available" };
        }

        // Atomic capacity check-and-increment
        const updatedSlot = await tx.bookingSlot.updateMany({
          where: {
            id: slot.id,
            status: "AVAILABLE",
            reservedCount: { lt: slot.capacity },
          },
          data: {
            reservedCount: { increment: 1 },
          },
        });

        if (updatedSlot.count === 0) {
          throw { status: 409, error: "SLOT_UNAVAILABLE", message: "Slot was just reserved by another customer" };
        }

        // Mark FULL if capacity reached
        const refreshed = await tx.bookingSlot.findUnique({ where: { id: slot.id } });
        if (refreshed && refreshed.reservedCount >= refreshed.capacity) {
          await tx.bookingSlot.update({ where: { id: slot.id }, data: { status: "FULL" } });
        }

        const reference = `STZ-BK-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

        const created = await tx.booking.create({
          data: {
            reference,
            idempotencyKey: body.idempotencyKey,
            customerId,
            vehicleId: body.vehicleId,
            partnerId: body.partnerId,
            branchId: body.branchId,
            serviceId: body.serviceId,
            slotId: slot.id,
            status: "PENDING_PARTNER_CONFIRMATION",
            preferredDate: slot.slotDate,
            preferredTime: slot.startTime,
            notes: body.notes,
            holdExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
          },
          include: {
            vehicle: true,
            partner: true,
            branch: true,
            service: true,
          },
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: created.id,
            oldStatus: null,
            newStatus: "PENDING_PARTNER_CONFIRMATION",
            actorId: request.user.userId,
          },
        });

        return created;
      });

      // Notify Partner & Broadcast Realtime
      await createNotification({
        userId: booking.partner.userId,
        type: "BOOKING_SUBMITTED",
        title: "New Booking Request",
        titleAr: "طلب حجز جديد",
        body: `Booking ${booking.reference} for ${booking.vehicle.make} ${booking.vehicle.model} on ${booking.preferredDate} at ${booking.preferredTime}.`,
        bodyAr: `طلب حجز ${booking.reference} لسيارة ${booking.vehicle.make} ${booking.vehicle.model} يوم ${booking.preferredDate}.`,
        deepLink: `/requests/${booking.id}`,
        referenceId: booking.id,
      });

      realtimeHub.publish({
        type: "booking.created",
        targetPartnerId: booking.partnerId,
        targetRoles: ["ADMIN", "PARTNER"],
        payload: { booking },
      });

      return reply.code(201).send(booking);
    } catch (err: unknown) {
      const e = err as { status?: number; error?: string; message?: string };
      if (e?.status) {
        return reply.code(e.status).send({ error: e.error, message: e.message });
      }
      throw err;
    }
  });

  // 5. List Bookings (Strictly Scoped by Role)
  app.get("/bookings", { preHandler: [authenticate] }, async (request) => {
    const { status } = request.query as { status?: string };
    const where: Record<string, unknown> = {};

    if (request.user.accountType === "CUSTOMER") {
      where.customerId = request.user.customerId;
    } else if (request.user.accountType === "PARTNER") {
      where.partnerId = request.user.partnerId;
    }
    if (status) {
      where.status = status;
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true, plateNumber: true, mileage: true } },
        partner: { select: { id: true, businessName: true, phone: true } },
        branch: { select: { id: true, name: true, city: true, address: true } },
        service: true,
        quotation: true,
        statusHistory: { orderBy: { createdAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return { items: bookings };
  });

  // 6. Single Booking Detail
  app.get("/bookings/:id", { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        vehicle: true,
        partner: true,
        branch: true,
        service: true,
        quotation: true,
        invoices: true,
        statusHistory: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!booking) return reply.code(404).send({ error: "NOT_FOUND" });

    if (request.user.accountType === "CUSTOMER" && booking.customerId !== request.user.customerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }
    if (request.user.accountType === "PARTNER" && booking.partnerId !== request.user.partnerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    return booking;
  });

  // 7. Update Booking Status (Server-side State Machine + Slot Release on Rejection/Cancellation)
  app.patch("/bookings/:id/status", { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        status: z.enum([
          "CONFIRMED",
          "REJECTED",
          "RESCHEDULE_REQUESTED",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "NO_SHOW",
        ]),
        reason: z.string().optional(),
        suggestedDate: z.string().optional(),
        suggestedTime: z.string().optional(),
      })
      .parse(request.body);

    const existing = await prisma.booking.findUnique({
      where: { id },
      include: { customer: { include: { user: true } }, partner: true, vehicle: true },
    });
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });

    if (request.user.accountType === "CUSTOMER" && existing.customerId !== request.user.customerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }
    if (request.user.accountType === "PARTNER" && existing.partnerId !== request.user.partnerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const allowed = ALLOWED_TRANSITIONS[request.user.accountType]?.[existing.status] ?? [];
    if (!allowed.includes(body.status)) {
      return reply.code(400).send({
        error: "INVALID_STATUS_TRANSITION",
        message: `Role ${request.user.accountType} cannot transition booking from ${existing.status} to ${body.status}`,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id },
        data: {
          status: body.status,
          rejectionReason: body.status === "REJECTED" ? body.reason : existing.rejectionReason,
          suggestedDate: body.suggestedDate ?? existing.suggestedDate,
          suggestedTime: body.suggestedTime ?? existing.suggestedTime,
          serviceStage: body.status === "COMPLETED" ? "COMPLETED" : existing.serviceStage,
        },
        include: { vehicle: true, partner: true, branch: true, service: true },
      });

      // Release slot capacity if rejected or cancelled
      if ((body.status === "REJECTED" || body.status === "CANCELLED") && existing.slotId) {
        const slot = await tx.bookingSlot.findUnique({ where: { id: existing.slotId } });
        if (slot && slot.reservedCount > 0) {
          await tx.bookingSlot.update({
            where: { id: slot.id },
            data: {
              reservedCount: { decrement: 1 },
              status: "AVAILABLE",
            },
          });
        }
      }

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          oldStatus: existing.status,
          newStatus: body.status,
          actorId: request.user.userId,
          reason: body.reason,
        },
      });

      return b;
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: `BOOKING_${body.status}`,
      entityType: "Booking",
      entityId: id,
      beforeData: { status: existing.status },
      afterData: { status: body.status, reason: body.reason },
    });

    await createNotification({
      userId: existing.customer.userId,
      type: `BOOKING_${body.status}`,
      title: `Booking ${body.status.replaceAll("_", " ")}`,
      titleAr: `تحديث حالة الحجز: ${body.status}`,
      body: `Your booking ${existing.reference} with ${existing.partner.businessName} is now ${body.status.replaceAll("_", " ")}.`,
      bodyAr: `تم تحديث حالة الحجز ${existing.reference} لدى ${existing.partner.businessName}.`,
      deepLink: `sterzo://access/bookings/${id}`,
      referenceId: id,
    });

    realtimeHub.publish({
      type: "booking.updated",
      targetPartnerId: existing.partnerId,
      targetUserIds: [existing.customer.userId],
      targetRoles: ["ADMIN", "PARTNER", "CUSTOMER"],
      payload: { booking: updated },
    });

    return updated;
  });

  // 8. Partner Service Execution Stage Update
  app.patch("/bookings/:id/service-stage", { preHandler: [requireRole("PARTNER", "ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        serviceStage: z.enum(["CUSTOMER_ARRIVED", "IN_PROGRESS", "AWAITING_CUSTOMER_APPROVAL", "COMPLETED"]),
      })
      .parse(request.body);

    const existing = await prisma.booking.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });
    if (request.user.accountType === "PARTNER" && existing.partnerId !== request.user.partnerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const newBookingStatus =
      body.serviceStage === "COMPLETED"
        ? "COMPLETED"
        : body.serviceStage === "IN_PROGRESS" || body.serviceStage === "CUSTOMER_ARRIVED"
          ? "IN_PROGRESS"
          : existing.status;

    const updated = await prisma.booking.update({
      where: { id },
      data: { serviceStage: body.serviceStage, status: newBookingStatus },
    });

    realtimeHub.publish({
      type: "booking.updated",
      targetPartnerId: existing.partnerId,
      targetUserIds: [existing.customer.userId],
      targetRoles: ["ADMIN", "PARTNER", "CUSTOMER"],
      payload: { booking: updated },
    });

    return updated;
  });

  // 9. Partner Submit Quotation
  app.post("/bookings/:id/quotation", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        amountEgp: z.number().positive(),
        description: z.string().min(3),
        items: z.array(z.object({ label: z.string(), amountEgp: z.number() })).default([]),
      })
      .parse(request.body);

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { customer: true },
    });
    if (!booking) return reply.code(404).send({ error: "NOT_FOUND" });
    if (booking.partnerId !== request.user.partnerId) {
      return reply.code(403).send({ error: "FORBIDDEN" });
    }

    const quotation = await prisma.quotation.upsert({
      where: { bookingId: id },
      update: {
        amountEgp: body.amountEgp,
        description: body.description,
        itemsJson: JSON.stringify(body.items),
        status: "PROVIDED",
      },
      create: {
        bookingId: id,
        partnerId: booking.partnerId,
        amountEgp: body.amountEgp,
        description: body.description,
        itemsJson: JSON.stringify(body.items),
        status: "PROVIDED",
      },
    });

    await prisma.booking.update({
      where: { id },
      data: { serviceStage: "AWAITING_CUSTOMER_APPROVAL" },
    });

    await createNotification({
      userId: booking.customer.userId,
      type: "QUOTATION_PROVIDED",
      title: "Service Quotation Provided",
      titleAr: "تم إرسال عرض السعر",
      body: `A quotation of ${body.amountEgp} EGP is ready for your approval on booking ${booking.reference}.`,
      bodyAr: `يتوفر عرض سعر بقيمة ${body.amountEgp} جنيه مصري للموافقة على الحجز ${booking.reference}.`,
      deepLink: `sterzo://access/bookings/${id}`,
      referenceId: id,
    });

    realtimeHub.publish({
      type: "quotation.updated",
      targetPartnerId: booking.partnerId,
      targetUserIds: [booking.customer.userId],
      payload: { bookingId: id, quotation },
    });

    return quotation;
  });

  // 10. Customer Respond to Quotation
  app.patch("/bookings/:id/quotation/respond", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z.object({ decision: z.enum(["CUSTOMER_APPROVED", "CUSTOMER_REJECTED"]) }).parse(request.body);

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { quotation: true, partner: true },
    });
    if (!booking || !booking.quotation) return reply.code(404).send({ error: "QUOTATION_NOT_FOUND" });
    if (booking.customerId !== request.user.customerId) return reply.code(403).send({ error: "FORBIDDEN" });

    const quotation = await prisma.quotation.update({
      where: { bookingId: id },
      data: { status: body.decision },
    });

    realtimeHub.publish({
      type: "quotation.updated",
      targetPartnerId: booking.partnerId,
      payload: { bookingId: id, quotation },
    });

    return quotation;
  });
}
