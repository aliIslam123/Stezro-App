import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, sha256 } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { fail, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { DAY, ownedVehicle } from "../lib/ownership.js";
import { pointsFor } from "../lib/points.js";
import { realtimeHub } from "../lib/realtime.js";
import { reference } from "../lib/reference.js";
import { getSettings } from "../lib/settings.js";

const CATEGORIES = ["SERVICE_BAY", "ROAD_READY", "ROADSIDE", "DETAIL_BAY", "PARTS_DESK", "STERZO_SELECT"] as const;

async function assertPrivilegesOn() {
  if (!(await getSettings()).privilegesEnabled) {
    fail(403, "PRIVILEGES_DISABLED", "Owner Privileges are not available now", "امتيازات المالك غير متاحة الآن");
  }
}

/** A voucher that passed its date stops working even if nobody touched it. */
export const isUsable = (r: { status: string; expiresAt: Date | null }) =>
  r.status === "PENDING" && (!r.expiresAt || r.expiresAt > new Date());

export async function invoicesLoyaltyRoutes(app: FastifyInstance) {
  // ---------- Invoices ----------

  app.post("/invoices", { preHandler: [requireRole("CUSTOMER", "PARTNER")] }, async (request, reply) => {
    const body = z
      .object({
        vehicleId: z.string(),
        bookingId: z.string().optional(),
        providerName: z.string().trim().min(2).max(120),
        invoiceNumber: z.string().trim().min(1).max(60),
        invoiceDate: z.coerce.date().max(new Date(Date.now() + DAY), "The date cannot be in the future"),
        amountEgp: z.number().positive().max(5_000_000),
        serviceCategory: z.enum(CATEGORIES),
        filePath: z.string().min(1),
        fileHash: z.string().max(128).optional(),
      })
      .parse(request.body);
    assertOwnUpload(body.filePath, request.user.userId);

    let customerId = request.user.customerId;
    let partnerId: string | null = null;
    if (request.user.accountType === "CUSTOMER") {
      await ownedVehicle(customerId, body.vehicleId);
    } else {
      // A partner may only invoice a vehicle it actually worked on.
      partnerId = request.user.partnerId!;
      const job = await prisma.booking.findFirst({
        where: { partnerId, vehicleId: body.vehicleId, ...(body.bookingId ? { id: body.bookingId } : {}) },
        orderBy: { createdAt: "desc" },
      });
      if (!job) fail(403, "FORBIDDEN", "This vehicle has no job with you", "لا توجد مهمة لهذه السيارة لديك");
      customerId = job!.customerId;
    }

    const fileHash = body.fileHash ?? sha256(`${body.filePath}:${body.invoiceNumber}`);
    const duplicate = await prisma.invoice.findFirst({
      where: {
        verificationStatus: { not: "REJECTED" },
        OR: [
          { fileHash },
          { invoiceNumber: body.invoiceNumber, providerName: { equals: body.providerName, mode: "insensitive" } },
          ...(body.bookingId ? [{ bookingId: body.bookingId }] : []),
        ],
      },
    });
    const invoice = await prisma.invoice.create({
      data: {
        ...body,
        fileHash,
        customerId: customerId!,
        partnerId,
        uploadedByUserId: request.user.userId,
        uploadedByRole: request.user.accountType,
        isDuplicateSuspect: Boolean(duplicate),
      },
    });
    realtimeHub.publish({ type: "invoice.submitted", targetRoles: ["ADMIN"], payload: { invoiceId: invoice.id } });
    return reply.code(201).send({ id: invoice.id, verificationStatus: invoice.verificationStatus });
  });

  app.get("/invoices", { preHandler: [authenticate] }, async (request) => {
    const { status } = request.query as { status?: string };
    const { accountType, customerId, partnerId } = request.user;
    const { privilegesEnabled } = await getSettings();
    const rules = privilegesEnabled ? await prisma.loyaltyRule.findMany({ where: { activeStatus: true } }) : [];
    const invoices = await prisma.invoice.findMany({
      where: {
        ...(accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId } : {}),
        ...(status ? { verificationStatus: status } : {}),
      },
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true } },
        partner: { select: { id: true, businessName: true } },
        reviews: { orderBy: { createdAt: "desc" } },
        pointsLedger: { where: { transactionType: "EARN" }, select: { points: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    return {
      items: invoices.map(({ filePath, fileHash: _hash, customer, pointsLedger, ...i }) => ({
        ...i,
        customer: { id: customer.id, name: customer.user.name, phone: accountType === "ADMIN" ? customer.user.phone : null },
        fileUrl: fileUrl(filePath),
        points: privilegesEnabled ? (pointsLedger[0]?.points ?? pointsFor(rules, i)) : null,
      })),
    };
  });

  app.post("/invoices/:id/review", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        decision: z.enum(["VERIFIED", "REJECTED", "NEEDS_INFO"]),
        reason: z.string().trim().max(500).optional(),
        notes: z.string().trim().max(1000).optional(),
      })
      .refine((b) => b.decision === "VERIFIED" || b.reason, { message: "Write a reason for the owner", path: ["reason"] })
      .parse(request.body);
    const settings = await getSettings();

    const result = await prisma.$transaction(async (tx) => {
      // The guarded update decides the winner, so points can never be credited twice.
      const claimed = await tx.invoice.updateMany({
        where: { id, verificationStatus: { notIn: ["VERIFIED"] } },
        data: { verificationStatus: body.decision },
      });
      const invoice = (await tx.invoice.findUnique({ where: { id }, include: { customer: true } })) ?? notFound("Invoice");
      if (claimed.count === 0) {
        fail(409, "ALREADY_VERIFIED", "This invoice is already verified", "تم اعتماد هذه الفاتورة بالفعل");
      }
      await tx.invoiceReview.create({ data: { invoiceId: id, adminId: request.user.userId, ...body } });

      let points = 0;
      if (body.decision === "VERIFIED" && settings.privilegesEnabled) {
        const rules = await tx.loyaltyRule.findMany({ where: { activeStatus: true } });
        points = pointsFor(rules, invoice);
        if (points > 0) {
          await tx.pointsLedger.create({
            data: {
              customerId: invoice.customerId,
              invoiceId: id,
              transactionType: "EARN",
              points,
              ruleVersion: rules.map((r) => r.id).join(","),
              reference: `PTS-INV-${id}`,
              reason: `${invoice.providerName} · ${invoice.invoiceNumber}`,
              actorId: request.user.userId,
            },
          });
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: { pointsBalance: { increment: points }, approvedPoints: { increment: points } },
          });
        }
      }
      return { invoice, points };
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: `INVOICE_${body.decision}`,
      entityType: "Invoice",
      entityId: id,
      afterData: { ...body, pointsCredited: result.points },
    });

    const { invoice, points } = result;
    const copy = {
      VERIFIED: [
        points > 0 ? `Invoice verified · +${points} points` : "Invoice verified",
        points > 0 ? `تم اعتماد الفاتورة · +${points} نقطة` : "تم اعتماد الفاتورة",
      ],
      REJECTED: ["Invoice not accepted", "لم يتم قبول الفاتورة"],
      NEEDS_INFO: ["Invoice needs more information", "الفاتورة تحتاج معلومات إضافية"],
    }[body.decision];
    await createNotification({
      userId: invoice.customer.userId,
      type: "INVOICE_REVIEWED",
      title: copy[0],
      titleAr: copy[1],
      body: body.reason ?? `${invoice.providerName} · ${invoice.invoiceNumber}`,
      bodyAr: body.reason ?? `${invoice.providerName} · ${invoice.invoiceNumber}`,
      deepLink: settings.privilegesEnabled ? "/privileges" : "/logbook",
      referenceId: id,
    });
    realtimeHub.publish({ type: "invoice.reviewed", targetRoles: ["ADMIN"], payload: { invoiceId: id } });
    realtimeHub.publish({ type: "invoice.reviewed", targetUserIds: [invoice.customer.userId], payload: { invoiceId: id, points } });
    return { id, verificationStatus: body.decision, points };
  });

  // ---------- Owner Privileges: customer ----------

  app.get("/loyalty/summary", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    await assertPrivilegesOn();
    const customerId = request.user.customerId!;
    const [customer, ledger, pending, rules, redemptions] = await Promise.all([
      prisma.customer.findUniqueOrThrow({ where: { id: customerId } }),
      prisma.pointsLedger.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.invoice.findMany({
        where: { customerId, verificationStatus: { in: ["UPLOADED", "PENDING_REVIEW", "UNDER_REVIEW", "NEEDS_INFO"] } },
      }),
      prisma.loyaltyRule.findMany({ where: { activeStatus: true } }),
      prisma.redemption.findMany({ where: { customerId }, include: { reward: true }, orderBy: { createdAt: "desc" }, take: 30 }),
    ]);
    const base = rules.find((r) => r.ruleType === "BASE_RATE");
    return {
      pointsBalance: customer.pointsBalance,
      pendingPoints: pending.reduce((sum, i) => sum + pointsFor(rules, i), 0),
      pendingInvoices: pending.length,
      pointsPer100Egp: base?.pointsPer100Egp ?? 0,
      ledger: ledger.map((l) => ({ id: l.id, type: l.transactionType, points: l.points, reason: l.reason, createdAt: l.createdAt })),
      redemptions: redemptions.map((r) => ({
        id: r.id,
        code: isUsable(r) ? r.code : null,
        status: r.status === "PENDING" && !isUsable(r) ? "EXPIRED" : r.status,
        pointsUsed: r.pointsUsed,
        expiresAt: r.expiresAt,
        createdAt: r.createdAt,
        name: r.reward.name,
        nameAr: r.reward.nameAr,
      })),
    };
  });

  app.get("/rewards", { preHandler: [authenticate] }, async (request) => {
    if (request.user.accountType !== "ADMIN") await assertPrivilegesOn();
    return {
      items: await prisma.reward.findMany({
        where: request.user.accountType === "ADMIN" ? {} : { activeStatus: true },
        orderBy: { pointsRequired: "asc" },
      }),
    };
  });

  app.post("/rewards/:id/redeem", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    await assertPrivilegesOn();
    const { id } = request.params as { id: string };
    const customerId = request.user.customerId!;
    const redemption = await prisma.$transaction(async (tx) => {
      const reward = (await tx.reward.findFirst({ where: { id, activeStatus: true } })) ?? notFound("Reward");
      const paid = await tx.customer.updateMany({
        where: { id: customerId, pointsBalance: { gte: reward.pointsRequired } },
        data: { pointsBalance: { decrement: reward.pointsRequired } },
      });
      if (paid.count === 0) fail(400, "INSUFFICIENT_POINTS", "You need more points for this", "رصيد نقاطك لا يكفي لهذه المكافأة");
      if (reward.stockCount !== null) {
        const taken = await tx.reward.updateMany({
          where: { id, stockCount: { gt: 0 } },
          data: { stockCount: { decrement: 1 } },
        });
        if (taken.count === 0) fail(409, "REWARD_OUT_OF_STOCK", "This reward has run out", "نفدت هذه المكافأة");
      }
      const created = await tx.redemption.create({
        data: {
          customerId,
          rewardId: id,
          pointsUsed: reward.pointsRequired,
          code: reference("STZ", 8),
          expiresAt: new Date(Date.now() + reward.validDays * DAY),
        },
        include: { reward: true },
      });
      await tx.pointsLedger.create({
        data: {
          customerId,
          redemptionId: created.id,
          transactionType: "REDEEM",
          points: -reward.pointsRequired,
          reference: `PTS-RDM-${created.id}`,
          reason: reward.name,
          actorId: request.user.userId,
        },
      });
      return created;
    });
    return reply.code(201).send({
      id: redemption.id,
      code: redemption.code,
      status: redemption.status,
      expiresAt: redemption.expiresAt,
      name: redemption.reward.name,
      nameAr: redemption.reward.nameAr,
    });
  });

  // ---------- Vouchers: partner checks, then uses ----------

  const voucherCode = z.object({ code: z.string().trim().toUpperCase().min(6).max(24) });

  async function findVoucher(code: string) {
    const found = await prisma.redemption.findUnique({
      where: { code },
      include: { reward: true, customer: { include: { user: { select: { id: true, name: true } } } } },
    });
    if (!found || !isUsable(found)) {
      fail(404, "VOUCHER_INVALID", "This code is not valid or was already used", "الكود غير صالح أو تم استخدامه من قبل");
    }
    return found!;
  }

  app.post("/partner/vouchers/check", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    await assertPrivilegesOn();
    const v = await findVoucher(voucherCode.parse(request.body).code);
    if (v.reward.partnerId && v.reward.partnerId !== request.user.partnerId) {
      fail(403, "VOUCHER_OTHER_PARTNER", "This voucher is for another partner", "هذا الكود مخصص لشريك آخر");
    }
    return { code: v.code, name: v.reward.name, nameAr: v.reward.nameAr, valueEgp: v.reward.valueEgp, customerName: v.customer.user.name, expiresAt: v.expiresAt };
  });

  app.post("/partner/vouchers/use", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    await assertPrivilegesOn();
    const v = await findVoucher(voucherCode.parse(request.body).code);
    if (v.reward.partnerId && v.reward.partnerId !== request.user.partnerId) {
      fail(403, "VOUCHER_OTHER_PARTNER", "This voucher is for another partner", "هذا الكود مخصص لشريك آخر");
    }
    const used = await prisma.redemption.updateMany({
      where: { id: v.id, status: "PENDING" },
      data: { status: "FULFILLED", partnerId: request.user.partnerId, fulfilledAt: new Date() },
    });
    if (used.count === 0) fail(409, "VOUCHER_INVALID", "This code was just used", "تم استخدام هذا الكود للتو");
    const partner = await prisma.partner.findUniqueOrThrow({ where: { id: request.user.partnerId! } });
    await createNotification({
      userId: v.customer.user.id,
      type: "VOUCHER_USED",
      title: "Voucher used",
      titleAr: "تم استخدام القسيمة",
      body: `${v.reward.name} at ${partner.businessName}`,
      bodyAr: `${v.reward.nameAr ?? v.reward.name} لدى ${partner.businessNameAr ?? partner.businessName}`,
      deepLink: "/privileges",
      referenceId: v.id,
    });
    return { success: true };
  });

  // ---------- Owner Privileges: admin ----------

  const admin = { preHandler: [requireRole("ADMIN")] };

  app.get("/loyalty/rules", admin, async () => ({
    items: await prisma.loyaltyRule.findMany({ orderBy: [{ activeStatus: "desc" }, { createdAt: "asc" }] }),
  }));

  const ruleBody = z.object({
    name: z.string().trim().min(2).max(120),
    ruleType: z.enum(["BASE_RATE", "CATEGORY_MULTIPLIER", "THRESHOLD_BONUS", "PROMOTION"]),
    serviceCategory: z.enum(CATEGORIES).nullable().optional(),
    partnerId: z.string().nullable().optional(),
    minInvoiceAmount: z.number().min(0).optional(),
    pointsPer100Egp: z.number().min(0).max(100).optional(),
    multiplier: z.number().min(0.1).max(10).optional(),
    bonusPoints: z.number().int().min(0).max(100_000).optional(),
    maxPoints: z.number().int().min(1).nullable().optional(),
    activeStatus: z.boolean().optional(),
  });

  app.post("/loyalty/rules", admin, async (request, reply) => {
    const body = ruleBody.parse(request.body);
    const rule = await prisma.$transaction(async (tx) => {
      // Two active base rates would make the result depend on row order.
      if (body.ruleType === "BASE_RATE") {
        await tx.loyaltyRule.updateMany({ where: { ruleType: "BASE_RATE" }, data: { activeStatus: false } });
      }
      return tx.loyaltyRule.create({ data: body });
    });
    await recordAuditLog({ actorId: request.user.userId, action: "POINTS_RULE_CREATED", entityType: "LoyaltyRule", entityId: rule.id, afterData: rule });
    return reply.code(201).send(rule);
  });

  app.patch("/loyalty/rules/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    const body = ruleBody.omit({ ruleType: true }).partial().parse(request.body);
    const before = (await prisma.loyaltyRule.findUnique({ where: { id } })) ?? notFound("Rule");
    const rule = await prisma.$transaction(async (tx) => {
      if (before.ruleType === "BASE_RATE" && body.activeStatus) {
        await tx.loyaltyRule.updateMany({ where: { ruleType: "BASE_RATE", id: { not: id } }, data: { activeStatus: false } });
      }
      return tx.loyaltyRule.update({ where: { id }, data: body });
    });
    await recordAuditLog({ actorId: request.user.userId, action: "POINTS_RULE_UPDATED", entityType: "LoyaltyRule", entityId: id, beforeData: before, afterData: rule });
    return rule;
  });

  app.post("/loyalty/adjust", admin, async (request, reply) => {
    await assertPrivilegesOn();
    const body = z
      .object({
        customerId: z.string(),
        points: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, "Enter a number other than zero"),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(request.body);
    const balance = await prisma.$transaction(async (tx) => {
      const changed = await tx.customer.updateMany({
        where: { id: body.customerId, pointsBalance: { gte: -body.points } },
        data: { pointsBalance: { increment: body.points } },
      });
      if (changed.count === 0) fail(400, "INSUFFICIENT_BALANCE", "The balance cannot go below zero", "لا يمكن أن يصبح الرصيد أقل من صفر");
      await tx.pointsLedger.create({
        data: { ...body, transactionType: "ADJUSTMENT", reference: reference("PTS-ADJ", 10), actorId: request.user.userId },
      });
      return (await tx.customer.findUniqueOrThrow({ where: { id: body.customerId } })).pointsBalance;
    });
    await recordAuditLog({ actorId: request.user.userId, action: "POINTS_ADJUSTED", entityType: "Customer", entityId: body.customerId, afterData: body });
    return reply.code(201).send({ pointsBalance: balance });
  });

  const rewardBody = z.object({
    name: z.string().trim().min(2).max(120),
    nameAr: z.string().trim().max(120).optional(),
    description: z.string().trim().max(500).optional(),
    descriptionAr: z.string().trim().max(500).optional(),
    rewardType: z.enum(["DISCOUNT", "FREE_SERVICE", "PARTNER_OFFER"]),
    pointsRequired: z.number().int().positive(),
    valueEgp: z.number().min(0).nullable().optional(),
    validDays: z.number().int().min(1).max(730).optional(),
    stockCount: z.number().int().min(0).nullable().optional(),
    partnerId: z.string().nullable().optional(),
    activeStatus: z.boolean().optional(),
  });

  app.post("/rewards", admin, async (request, reply) => reply.code(201).send(await prisma.reward.create({ data: rewardBody.parse(request.body) })));

  app.patch("/rewards/:id", admin, async (request) => {
    const { id } = request.params as { id: string };
    return prisma.reward.update({ where: { id }, data: rewardBody.partial().parse(request.body) });
  });

  app.get("/redemptions", admin, async () => {
    const items = await prisma.redemption.findMany({
      include: {
        reward: { select: { name: true, valueEgp: true } },
        partner: { select: { businessName: true } },
        customer: { include: { user: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return {
      items: items.map(({ customer, ...r }) => ({
        ...r,
        status: r.status === "PENDING" && !isUsable(r) ? "EXPIRED" : r.status,
        customerName: customer.user.name,
      })),
    };
  });

  app.post("/redemptions/:id/cancel", admin, async (request) => {
    const { id } = request.params as { id: string };
    await prisma.$transaction(async (tx) => {
      const cancelled = await tx.redemption.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED" } });
      if (cancelled.count === 0) fail(400, "INVALID_STATUS_TRANSITION", "Only an unused voucher can be cancelled", "يمكن إلغاء القسيمة غير المستخدمة فقط");
      const r = await tx.redemption.findUniqueOrThrow({ where: { id }, include: { reward: true } });
      await tx.customer.update({ where: { id: r.customerId }, data: { pointsBalance: { increment: r.pointsUsed } } });
      await tx.reward.updateMany({ where: { id: r.rewardId, stockCount: { not: null } }, data: { stockCount: { increment: 1 } } });
      await tx.pointsLedger.create({
        data: {
          customerId: r.customerId,
          redemptionId: id,
          transactionType: "ADJUSTMENT",
          points: r.pointsUsed,
          reference: `PTS-RFD-${id}`,
          reason: `Refund: ${r.reward.name}`,
          actorId: request.user.userId,
        },
      });
    });
    await recordAuditLog({ actorId: request.user.userId, action: "VOUCHER_CANCELLED", entityType: "Redemption", entityId: id });
    return { success: true };
  });
}
