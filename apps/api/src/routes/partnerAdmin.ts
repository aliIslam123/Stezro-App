import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { realtimeHub } from "../lib/realtime.js";

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(mins: number): string {
  const h = String(Math.floor(mins / 60)).padStart(2, "0");
  const m = String(mins % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export async function partnerAdminRoutes(app: FastifyInstance) {
  // ==========================================
  // PARTNER PORTAL ROUTES (Strictly Partner-Scoped)
  // ==========================================

  app.get("/partner/overview", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const partnerId = request.user.partnerId!;
    const today = new Date().toISOString().slice(0, 10);

    const [pendingCount, confirmedTodayCount, inProgressCount, completedCount, roadsideOpenCount, recentBookings] =
      await Promise.all([
        prisma.booking.count({ where: { partnerId, status: "PENDING_PARTNER_CONFIRMATION" } }),
        prisma.booking.count({ where: { partnerId, preferredDate: today, status: "CONFIRMED" } }),
        prisma.booking.count({ where: { partnerId, status: "IN_PROGRESS" } }),
        prisma.booking.count({ where: { partnerId, status: "COMPLETED" } }),
        prisma.roadsideRequest.count({ where: { partnerId, status: { in: ["SUBMITTED", "ACCEPTED", "DISPATCHED"] } } }),
        prisma.booking.findMany({
          where: { partnerId },
          include: {
            customer: { include: { user: { select: { name: true, phone: true } } } },
            vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true, plateNumber: true } },
            branch: { select: { id: true, name: true } },
            service: { select: { id: true, name: true } },
            quotation: true,
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
      ]);

    return {
      kpis: { pendingCount, confirmedTodayCount, inProgressCount, completedCount, roadsideOpenCount },
      recentBookings,
    };
  });

  app.get("/partner/profile", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    return prisma.partner.findUnique({
      where: { id: request.user.partnerId! },
      include: {
        branches: true,
        partnerServices: { include: { service: true } },
      },
    });
  });

  app.patch("/partner/profile", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const body = z
      .object({
        businessName: z.string().min(2).optional(),
        businessNameAr: z.string().optional(),
        phone: z.string().optional(),
        description: z.string().optional(),
      })
      .parse(request.body);

    return prisma.partner.update({
      where: { id: request.user.partnerId! },
      data: body,
    });
  });

  app.get("/partner/availability", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const partnerId = request.user.partnerId!;
    const { branchId } = request.query as { branchId?: string };

    const [rules, blockedDates, slots] = await Promise.all([
      prisma.partnerAvailabilityRule.findMany({
        where: { partnerId, ...(branchId ? { branchId } : {}) },
        orderBy: { dayOfWeek: "asc" },
      }),
      prisma.partnerBlockedDate.findMany({
        where: { partnerId, ...(branchId ? { branchId } : {}) },
        orderBy: { blockedDate: "asc" },
      }),
      prisma.bookingSlot.findMany({
        where: { partnerId, ...(branchId ? { branchId } : {}) },
        orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
        take: 100,
      }),
    ]);

    return { rules, blockedDates, slots };
  });

  app.put("/partner/availability/rules", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const partnerId = request.user.partnerId!;
    const body = z
      .object({
        branchId: z.string(),
        rules: z.array(
          z.object({
            dayOfWeek: z.number().int().min(0).max(6),
            openTime: z.string(),
            closeTime: z.string(),
            slotDurationMinutes: z.number().int().min(15).max(240),
            dailyCapacity: z.number().int().min(1).max(20),
            breakStart: z.string().nullable().optional(),
            breakEnd: z.string().nullable().optional(),
            isOpen: z.boolean(),
          })
        ),
      })
      .parse(request.body);

    const branch = await prisma.partnerBranch.findUnique({ where: { id: body.branchId } });
    if (!branch || branch.partnerId !== partnerId) {
      return reply.code(403).send({ error: "BRANCH_ACCESS_DENIED" });
    }

    const saved = [];
    for (const r of body.rules) {
      const rule = await prisma.partnerAvailabilityRule.upsert({
        where: { branchId_dayOfWeek: { branchId: body.branchId, dayOfWeek: r.dayOfWeek } },
        update: { ...r, partnerId },
        create: { ...r, partnerId, branchId: body.branchId },
      });
      saved.push(rule);
    }

    realtimeHub.publish({
      type: "availability.updated",
      targetPartnerId: partnerId,
      targetRoles: ["ADMIN", "PARTNER", "CUSTOMER"],
      payload: { branchId: body.branchId },
    });

    return { rules: saved };
  });

  // Generate concrete BookingSlots for a date range based on PartnerAvailabilityRules
  app.post("/partner/availability/generate-slots", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const partnerId = request.user.partnerId!;
    const body = z
      .object({
        branchId: z.string(),
        startDate: z.string(), // YYYY-MM-DD
        days: z.number().int().min(1).max(60).default(14),
      })
      .parse(request.body);

    const branch = await prisma.partnerBranch.findUnique({ where: { id: body.branchId } });
    if (!branch || branch.partnerId !== partnerId) {
      return reply.code(403).send({ error: "BRANCH_ACCESS_DENIED" });
    }

    const rules = await prisma.partnerAvailabilityRule.findMany({ where: { branchId: body.branchId, partnerId } });
    const ruleByDay = new Map(rules.map((r) => [r.dayOfWeek, r]));

    let createdCount = 0;
    const baseDate = new Date(`${body.startDate}T00:00:00Z`);

    for (let i = 0; i < body.days; i++) {
      const d = new Date(baseDate.getTime() + i * 86400 * 1000);
      const dateStr = d.toISOString().slice(0, 10);
      const dayOfWeek = d.getUTCDay();
      const rule = ruleByDay.get(dayOfWeek);
      if (!rule || !rule.isOpen) continue;

      const blocked = await prisma.partnerBlockedDate.findUnique({
        where: { branchId_blockedDate: { branchId: body.branchId, blockedDate: dateStr } },
      });
      if (blocked) continue;

      const startM = timeToMinutes(rule.openTime);
      const endM = timeToMinutes(rule.closeTime);
      const breakStartM = rule.breakStart ? timeToMinutes(rule.breakStart) : null;
      const breakEndM = rule.breakEnd ? timeToMinutes(rule.breakEnd) : null;

      for (let m = startM; m + rule.slotDurationMinutes <= endM; m += rule.slotDurationMinutes) {
        const slotEndM = m + rule.slotDurationMinutes;
        if (breakStartM !== null && breakEndM !== null && m < breakEndM && slotEndM > breakStartM) {
          continue;
        }
        const startTime = minutesToTime(m);
        const endTime = minutesToTime(slotEndM);

        await prisma.bookingSlot.upsert({
          where: { branchId_slotDate_startTime: { branchId: body.branchId, slotDate: dateStr, startTime } },
          update: {},
          create: {
            partnerId,
            branchId: body.branchId,
            slotDate: dateStr,
            startTime,
            endTime,
            capacity: rule.dailyCapacity,
            reservedCount: 0,
            status: "AVAILABLE",
          },
        });
        createdCount++;
      }
    }

    realtimeHub.publish({
      type: "availability.updated",
      targetPartnerId: partnerId,
      targetRoles: ["ADMIN", "PARTNER", "CUSTOMER"],
      payload: { branchId: body.branchId, startDate: body.startDate },
    });

    return { generatedSlots: createdCount };
  });

  app.post("/partner/availability/block-date", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const partnerId = request.user.partnerId!;
    const body = z
      .object({
        branchId: z.string(),
        blockedDate: z.string(),
        reason: z.string().optional(),
      })
      .parse(request.body);

    const branch = await prisma.partnerBranch.findUnique({ where: { id: body.branchId } });
    if (!branch || branch.partnerId !== partnerId) return reply.code(403).send({ error: "FORBIDDEN" });

    const blocked = await prisma.partnerBlockedDate.upsert({
      where: { branchId_blockedDate: { branchId: body.branchId, blockedDate: body.blockedDate } },
      update: { reason: body.reason },
      create: { partnerId, branchId: body.branchId, blockedDate: body.blockedDate, reason: body.reason },
    });

    await prisma.bookingSlot.updateMany({
      where: { branchId: body.branchId, slotDate: body.blockedDate, reservedCount: 0 },
      data: { status: "BLOCKED" },
    });

    return blocked;
  });

  // ==========================================
  // ADMIN PORTAL ROUTES (Super Admin)
  // ==========================================

  app.get("/admin/overview", { preHandler: [requireRole("ADMIN")] }, async () => {
    const [
      totalCustomers,
      totalVehicles,
      activeVehicles,
      totalPartners,
      totalBookings,
      pendingBookings,
      pendingInvoices,
      pendingLogbook,
      openRoadside,
      pointsSum,
    ] = await Promise.all([
      prisma.customer.count(),
      prisma.vehicle.count(),
      prisma.vehicle.count({ where: { status: "ACTIVE" } }),
      prisma.partner.count({ where: { status: "ACTIVE" } }),
      prisma.booking.count(),
      prisma.booking.count({ where: { status: "PENDING_PARTNER_CONFIRMATION" } }),
      prisma.invoice.count({ where: { verificationStatus: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } } }),
      prisma.logbookRecord.count({ where: { verificationStatus: "SUBMITTED" } }),
      prisma.roadsideRequest.count({ where: { status: { in: ["SUBMITTED", "ACCEPTED", "DISPATCHED"] } } }),
      prisma.pointsLedger.aggregate({ where: { transactionType: "EARN" }, _sum: { points: true } }),
    ]);

    return {
      kpis: {
        totalCustomers,
        totalVehicles,
        activeVehicles,
        totalPartners,
        totalBookings,
        pendingBookings,
        pendingInvoices,
        pendingLogbook,
        openRoadside,
        totalPointsIssued: pointsSum._sum.points ?? 0,
      },
    };
  });

  app.get("/admin/customers", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { q } = request.query as { q?: string };
    const customers = await prisma.customer.findMany({
      where: q
        ? {
            user: {
              OR: [
                { name: { contains: q } },
                { username: { contains: q.toLowerCase() } },
                { phone: { contains: q } },
                { email: { contains: q } },
              ],
            },
          }
        : undefined,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
            phone: true,
            email: true,
            status: true,
            mustChangePassword: true,
            createdAt: true,
          },
        },
        ownerships: { where: { ownershipStatus: "ACTIVE" }, include: { vehicle: true } },
        _count: { select: { bookings: true, invoices: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return { items: customers };
  });

  app.patch("/admin/customers/:userId/status", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { userId } = request.params as { userId: string };
    const body = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }).parse(request.body);
    const updated = await prisma.user.update({ where: { id: userId }, data: { status: body.status } });
    await recordAuditLog({
      actorId: request.user.userId,
      action: `CUSTOMER_STATUS_${body.status}`,
      entityType: "User",
      entityId: userId,
    });
    return updated;
  });

  // Admin issues a username + temporary password; the customer must change it on first login.
  app.post("/admin/customers", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        name: z.string().min(2),
        username: z.string().regex(/^[a-zA-Z0-9._-]{3,32}$/, "Username: 3-32 letters, numbers, dots, dashes or underscores"),
        password: z.string().min(6),
        phone: z.string().min(6).optional(),
        email: z.string().email().optional(),
        city: z.string().optional(),
      })
      .parse(request.body);

    const username = body.username.trim().toLowerCase();
    const conflict = await prisma.user.findFirst({
      where: {
        OR: [
          { username },
          { email: username },
          ...(body.email ? [{ email: body.email.toLowerCase() }] : []),
          ...(body.phone ? [{ phone: body.phone }] : []),
        ],
      },
    });
    if (conflict) {
      return reply.code(409).send({ error: "ACCOUNT_EXISTS", message: "Username, email or phone is already in use" });
    }

    const user = await prisma.user.create({
      data: {
        name: body.name,
        username,
        phone: body.phone,
        email: body.email?.toLowerCase(),
        passwordHash: await bcrypt.hash(body.password, 10),
        mustChangePassword: true,
        accountType: "CUSTOMER",
        customer: { create: { city: body.city } },
      },
      include: { customer: true },
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: "CUSTOMER_ACCOUNT_CREATED",
      entityType: "User",
      entityId: user.id,
      afterData: { username },
    });

    return reply.code(201).send({
      id: user.id,
      name: user.name,
      username: user.username,
      customerId: user.customer?.id,
      mustChangePassword: user.mustChangePassword,
    });
  });

  // Admin resets any account to a new temporary password (forces a change on next login).
  app.post("/admin/users/:userId/reset-password", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const { userId } = request.params as { userId: string };
    const body = z.object({ password: z.string().min(6) }).parse(request.body);
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND", message: "User not found" });

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(body.password, 10), mustChangePassword: true },
    });
    await recordAuditLog({
      actorId: request.user.userId,
      action: "PASSWORD_RESET_BY_ADMIN",
      entityType: "User",
      entityId: userId,
    });
    return { success: true, username: existing.username, mustChangePassword: true };
  });

  app.get("/admin/vehicles", { preHandler: [requireRole("ADMIN")] }, async () => {
    const vehicles = await prisma.vehicle.findMany({
      include: {
        ownerships: {
          where: { ownershipStatus: "ACTIVE" },
          include: { customer: { include: { user: { select: { name: true, phone: true } } } } },
        },
        qrTokens: { orderBy: { createdAt: "desc" }, take: 1 },
        media: { orderBy: { displayOrder: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return { items: vehicles };
  });

  app.post("/admin/vehicles", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        sterzoId: z.string().min(4),
        vin: z.string().min(6),
        make: z.string().min(2),
        model: z.string().min(1),
        year: z.number().int().min(1980).max(2030),
        color: z.string().optional(),
        plateNumber: z.string().optional(),
        mileage: z.number().int().min(0).default(0),
      })
      .parse(request.body);

    const vehicle = await prisma.vehicle.create({
      data: {
        ...body,
        status: "UNACTIVATED",
      },
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: "VEHICLE_CREATED",
      entityType: "Vehicle",
      entityId: vehicle.id,
      afterData: vehicle,
    });

    return reply.code(201).send(vehicle);
  });

  app.get("/admin/partners", { preHandler: [requireRole("ADMIN")] }, async () => {
    const partners = await prisma.partner.findMany({
      include: {
        user: { select: { id: true, email: true, status: true } },
        branches: true,
        _count: { select: { bookings: true, invoices: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return { items: partners };
  });

  app.post("/admin/partners", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        businessName: z.string().min(2),
        businessNameAr: z.string().optional(),
        category: z.enum(["SERVICE_BAY", "ROADSIDE", "DETAIL_BAY", "PARTS_DESK", "STERZO_SELECT"]),
        phone: z.string().min(6),
        email: z.string().email(),
        password: z.string().min(6),
        isSterzoSelect: z.boolean().default(false),
        branchName: z.string().default("Main Branch"),
        branchCity: z.string().default("Cairo"),
        branchAddress: z.string().default("New Cairo, Egypt"),
      })
      .parse(request.body);

    const passwordHash = await bcrypt.hash(body.password, 10);

    const partner = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: body.businessName,
          email: body.email.toLowerCase(),
          phone: body.phone,
          passwordHash,
          accountType: "PARTNER",
        },
      });
      return tx.partner.create({
        data: {
          userId: user.id,
          businessName: body.businessName,
          businessNameAr: body.businessNameAr,
          category: body.category,
          phone: body.phone,
          email: body.email.toLowerCase(),
          isSterzoSelect: body.isSterzoSelect,
          branches: {
            create: {
              name: body.branchName,
              city: body.branchCity,
              address: body.branchAddress,
            },
          },
        },
        include: { branches: true },
      });
    });

    return reply.code(201).send(partner);
  });

  app.patch("/admin/partners/:id", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z.object({ status: z.enum(["ACTIVE", "INACTIVE"]).optional(), isSterzoSelect: z.boolean().optional() }).parse(request.body);
    return prisma.partner.update({ where: { id }, data: body });
  });

  app.get("/admin/logbook", { preHandler: [requireRole("ADMIN")] }, async () => {
    const records = await prisma.logbookRecord.findMany({
      include: {
        vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true } },
        customer: { include: { user: { select: { name: true, phone: true } } } },
      },
      orderBy: { createdAt: "desc" },
    });
    return { items: records };
  });

  app.patch("/admin/logbook/:id/review", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        verificationStatus: z.enum(["UNDER_REVIEW", "VERIFIED", "REJECTED"]),
        reviewerNotes: z.string().optional(),
      })
      .parse(request.body);

    const updated = await prisma.logbookRecord.update({
      where: { id },
      data: {
        verificationStatus: body.verificationStatus,
        reviewerNotes: body.reviewerNotes,
        reviewedById: request.user.userId,
        reviewedAt: new Date(),
      },
      include: { customer: true },
    });

    if (updated.customer?.userId) {
      await createNotification({
        userId: updated.customer.userId,
        type: "LOGBOOK_REVIEWED",
        title: `Logbook Entry ${body.verificationStatus}`,
        body: `Your logbook record (${updated.recordType}) is now ${body.verificationStatus}.`,
        deepLink: `sterzo://logbook`,
        referenceId: id,
      });
    }

    return updated;
  });

  app.get("/admin/maintenance", { preHandler: [requireRole("ADMIN")] }, async () => {
    const events = await prisma.maintenanceEvent.findMany({
      include: { vehicle: { select: { id: true, sterzoId: true, make: true, model: true } } },
      orderBy: { dueDate: "asc" },
    });
    return { items: events };
  });

  app.post("/admin/maintenance", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        vehicleId: z.string(),
        category: z.enum(["ATTENTION", "CARE", "COVERAGE", "OPPORTUNITY", "OWNERSHIP"]),
        systemType: z.enum(["CALENDAR", "CHECKIN", "MILEAGE", "WARRANTY", "PRESERVATION"]),
        title: z.string().min(2),
        titleAr: z.string().optional(),
        description: z.string().optional(),
        dueDate: z.string().optional(),
        dueMileage: z.number().int().optional(),
        status: z.enum(["UPCOMING", "ACTION_REQUIRED"]).default("UPCOMING"),
      })
      .parse(request.body);

    const created = await prisma.maintenanceEvent.create({
      data: {
        ...body,
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
      },
    });
    return reply.code(201).send(created);
  });

  app.get("/admin/audit-logs", { preHandler: [requireRole("ADMIN")] }, async () => {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { id: true, name: true, accountType: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { items: logs };
  });

  app.get("/admin/reports", { preHandler: [requireRole("ADMIN")] }, async () => {
    const [bookingsByStatus, invoicesByStatus, roadsideByType] = await Promise.all([
      prisma.booking.groupBy({ by: ["status"], _count: { id: true } }),
      prisma.invoice.groupBy({ by: ["verificationStatus"], _count: { id: true }, _sum: { amountEgp: true } }),
      prisma.roadsideRequest.groupBy({ by: ["assistanceType"], _count: { id: true } }),
    ]);
    return { bookingsByStatus, invoicesByStatus, roadsideByType };
  });
}
