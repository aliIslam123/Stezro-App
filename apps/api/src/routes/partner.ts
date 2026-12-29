import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../lib/auth.js";
import { fail, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { SLOT_HORIZON_DAYS, cairoToday, ensureSlots, generateSlots, hhmm, isoDate } from "../lib/slots.js";

export async function partnerRoutes(app: FastifyInstance) {
  const partner = { preHandler: [requireRole("PARTNER")] };

  const ownBranch = async (branchId: string, partnerId: string) =>
    (await prisma.partnerBranch.findFirst({ where: { id: branchId, partnerId } })) ?? notFound("Branch");

  app.get("/partner/overview", partner, async (request) => {
    const partnerId = request.user.partnerId!;
    const today = cairoToday();
    const [requests, todayCount, inProgress, roadside, products, completed, issues, issuesTotal] = await Promise.all([
      prisma.booking.count({ where: { partnerId, status: { in: ["PENDING_PARTNER_CONFIRMATION", "RESCHEDULE_REQUESTED"] } } }),
      prisma.booking.count({ where: { partnerId, preferredDate: today, status: { in: ["CONFIRMED", "CHECKED_IN"] } } }),
      prisma.booking.count({ where: { partnerId, status: "IN_PROGRESS" } }),
      prisma.roadsideRequest.count({ where: { partnerId, status: { in: ["QUOTE_REQUESTED", "SUBMITTED", "ACCEPTED"] } } }),
      prisma.productRequest.count({ where: { partnerId, status: { in: ["REQUESTED", "ACCEPTED"] } } }),
      prisma.booking.findMany({
        where: { partnerId, status: "COMPLETED", completedAt: { gte: new Date(`${today.slice(0, 7)}-01T00:00:00Z`) } },
        select: { finalAmountEgp: true },
      }),
      prisma.issueReport.count({ where: { partnerId, sharedWithPartner: true, status: { in: ["SUBMITTED", "IN_REVIEW"] } } }),
      prisma.issueReport.count({ where: { partnerId, sharedWithPartner: true } }),
    ]);
    return {
      requests,
      today: todayCount,
      inProgress,
      roadside,
      products,
      issues,
      issuesTotal,
      monthCompleted: completed.length,
      monthAmountEgp: completed.reduce((sum, b) => sum + (b.finalAmountEgp ?? 0), 0),
    };
  });

  // ---------- Profile ----------

  app.get("/partner/profile", partner, async (request) => {
    const { coverPath, ...profile } = await prisma.partner.findUniqueOrThrow({
      where: { id: request.user.partnerId! },
      include: { branches: { orderBy: { createdAt: "asc" } } },
      omit: { commissionPct: true },
    });
    return { ...profile, coverUrl: fileUrl(coverPath) };
  });

  app.patch("/partner/profile", partner, async (request) => {
    const body = z
      .object({
        businessName: z.string().trim().min(2).max(120).optional(),
        businessNameAr: z.string().trim().max(120).optional(),
        phone: z.string().trim().min(6).max(20).optional(),
        description: z.string().trim().max(500).optional(),
        coverPath: z.string().optional(),
      })
      .parse(request.body);
    assertOwnUpload(body.coverPath, request.user.userId);
    await prisma.partner.update({ where: { id: request.user.partnerId! }, data: body });
    return { success: true };
  });

  const branchBody = z.object({
    name: z.string().trim().min(2).max(80),
    nameAr: z.string().trim().max(80).optional(),
    city: z.string().trim().min(2).max(60),
    address: z.string().trim().min(4).max(200),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    phone: z.string().trim().max(20).optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  });

  app.post("/partner/branches", partner, async (request, reply) =>
    reply.code(201).send(
      await prisma.partnerBranch.create({ data: { ...branchBody.parse(request.body), partnerId: request.user.partnerId! } })
    )
  );

  app.patch("/partner/branches/:id", partner, async (request) => {
    const { id } = request.params as { id: string };
    await ownBranch(id, request.user.partnerId!);
    return prisma.partnerBranch.update({ where: { id }, data: branchBody.partial().parse(request.body) });
  });

  // ---------- Services & pricing ----------

  app.get("/partner/services", partner, async (request) => {
    const [catalog, mine] = await Promise.all([
      prisma.serviceCatalog.findMany({ where: { activeStatus: true }, orderBy: [{ category: "asc" }, { displayOrder: "asc" }] }),
      prisma.partnerService.findMany({ where: { partnerId: request.user.partnerId }, include: { service: true, branch: { select: { id: true, name: true } } } }),
    ]);
    return { catalog, items: mine };
  });

  const offerFields = z.object({
    priceModel: z.enum(["FIXED", "DISTANCE", "QUOTE"]),
    priceEgp: z.number().positive().max(5_000_000).nullable().optional(),
    includedKm: z.number().min(0).max(1000).nullable().optional(),
    perKmEgp: z.number().min(0).max(10_000).nullable().optional(),
    instantBooking: z.boolean().default(false),
    durationMinutes: z.number().int().min(5).max(43_200).nullable().optional(),
    preparation: z.string().trim().max(300).nullable().optional(),
    compatibleMakes: z.string().trim().max(200).default(""),
    notes: z.string().trim().max(300).nullable().optional(),
    activeStatus: z.boolean().default(true),
  });

  function assertPrice(body: z.infer<typeof offerFields>, category: string) {
    if (body.priceModel !== "QUOTE" && !body.priceEgp) {
      fail(400, "PRICE_REQUIRED", "Enter the price customers will pay", "أدخل السعر الذي سيدفعه العميل");
    }
    if (body.priceModel === "DISTANCE" && (category !== "ROADSIDE" || body.perKmEgp == null)) {
      fail(400, "PRICE_REQUIRED", "Distance pricing is for roadside and needs a price per km", "التسعير بالمسافة لخدمات الطريق ويحتاج سعر الكيلومتر");
    }
    if (body.instantBooking && body.priceModel !== "FIXED") {
      fail(400, "INSTANT_NEEDS_PRICE", "Instant booking needs a fixed price", "الحجز الفوري يحتاج سعرًا ثابتًا");
    }
  }

  app.post("/partner/services", partner, async (request, reply) => {
    const { serviceId, branchId, ...body } = offerFields.extend({ serviceId: z.string(), branchId: z.string() }).parse(request.body);
    const partnerId = request.user.partnerId!;
    await ownBranch(branchId, partnerId);
    const service = (await prisma.serviceCatalog.findUnique({ where: { id: serviceId } })) ?? notFound("Service");
    assertPrice(body, service.category);
    const key = { partnerId, branchId, serviceId };
    return reply.code(201).send(
      await prisma.partnerService.upsert({ where: { partnerId_branchId_serviceId: key }, update: body, create: { ...key, ...body } })
    );
  });

  app.put("/partner/services/:id", partner, async (request) => {
    const { id } = request.params as { id: string };
    const body = offerFields.parse(request.body);
    const offer =
      (await prisma.partnerService.findFirst({ where: { id, partnerId: request.user.partnerId }, include: { service: true } })) ??
      notFound("Service");
    assertPrice(body, offer.service.category);
    return prisma.partnerService.update({ where: { id }, data: body });
  });

  // ---------- Availability ----------

  app.get("/partner/availability", partner, async (request) => {
    const partnerId = request.user.partnerId!;
    const { branchId } = z.object({ branchId: z.string() }).parse(request.query);
    await ownBranch(branchId, partnerId);
    await ensureSlots(branchId);
    const [rules, blockedDates, slots] = await Promise.all([
      prisma.partnerAvailabilityRule.findMany({ where: { branchId }, orderBy: { dayOfWeek: "asc" } }),
      prisma.partnerBlockedDate.findMany({ where: { branchId, blockedDate: { gte: cairoToday() } }, orderBy: { blockedDate: "asc" } }),
      prisma.bookingSlot.findMany({
        where: { branchId, slotDate: { gte: cairoToday() } },
        orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
        take: 300,
      }),
    ]);
    return { rules, blockedDates, slots };
  });

  /** Saves the weekly schedule and rebuilds the next weeks. Times customers already booked are kept. */
  app.put("/partner/availability/rules", partner, async (request) => {
    const partnerId = request.user.partnerId!;
    const body = z
      .object({
        branchId: z.string(),
        rules: z
          .array(
            z
              .object({
                dayOfWeek: z.number().int().min(0).max(6),
                isOpen: z.boolean(),
                openTime: z.string().regex(hhmm),
                closeTime: z.string().regex(hhmm),
                slotDurationMinutes: z.number().int().min(15).max(480),
                dailyCapacity: z.number().int().min(1).max(20),
                breakStart: z.string().regex(hhmm).nullable().optional(),
                breakEnd: z.string().regex(hhmm).nullable().optional(),
              })
              .refine((r) => !r.isOpen || r.openTime < r.closeTime, { message: "Closing time must be after opening time" })
          )
          .length(7),
      })
      .parse(request.body);
    await ownBranch(body.branchId, partnerId);
    await prisma.$transaction([
      ...body.rules.map((r) =>
        prisma.partnerAvailabilityRule.upsert({
          where: { branchId_dayOfWeek: { branchId: body.branchId, dayOfWeek: r.dayOfWeek } },
          update: r,
          create: { ...r, partnerId, branchId: body.branchId },
        })
      ),
      prisma.bookingSlot.deleteMany({
        where: { branchId: body.branchId, slotDate: { gte: cairoToday() }, reservedCount: 0, bookings: { none: {} } },
      }),
    ]);
    return { createdSlots: await generateSlots(body.branchId, cairoToday(), SLOT_HORIZON_DAYS) };
  });

  app.post("/partner/availability/block-date", partner, async (request) => {
    const body = z
      .object({ branchId: z.string(), blockedDate: z.string().regex(isoDate), reason: z.string().trim().max(120).optional() })
      .parse(request.body);
    await ownBranch(body.branchId, request.user.partnerId!);
    await prisma.partnerBlockedDate.upsert({
      where: { branchId_blockedDate: { branchId: body.branchId, blockedDate: body.blockedDate } },
      update: { reason: body.reason },
      create: { ...body, partnerId: request.user.partnerId! },
    });
    await prisma.bookingSlot.updateMany({ where: { branchId: body.branchId, slotDate: body.blockedDate }, data: { status: "BLOCKED" } });
    const booked = await prisma.booking.count({
      where: { branchId: body.branchId, preferredDate: body.blockedDate, status: { in: ["CONFIRMED", "PENDING_PARTNER_CONFIRMATION"] } },
    });
    return { success: true, existingBookings: booked };
  });

  app.delete("/partner/availability/block-date/:id", partner, async (request) => {
    const { id } = request.params as { id: string };
    const blocked =
      (await prisma.partnerBlockedDate.findFirst({ where: { id, partnerId: request.user.partnerId } })) ?? notFound("Date");
    await prisma.partnerBlockedDate.delete({ where: { id } });
    const slots = await prisma.bookingSlot.findMany({ where: { branchId: blocked.branchId, slotDate: blocked.blockedDate, status: "BLOCKED" } });
    for (const s of slots) {
      await prisma.bookingSlot.update({ where: { id: s.id }, data: { status: s.reservedCount >= s.capacity ? "FULL" : "AVAILABLE" } });
    }
    await generateSlots(blocked.branchId, blocked.blockedDate, 1);
    return { success: true };
  });
}
