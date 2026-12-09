import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, sha256 } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";
import { realtimeHub } from "../lib/realtime.js";

async function calculatePointsForInvoice(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  invoice: { amountEgp: number; serviceCategory: string; partnerId: string | null }
): Promise<{ points: number; ruleVersion: string }> {
  const rules = await tx.loyaltyRule.findMany({ where: { activeStatus: true } });

  const baseRule = rules.find((r) => r.ruleType === "BASE_RATE");
  const baseRate = baseRule?.pointsPer100Egp ?? 10; // default 10 pts per 100 EGP
  let points = Math.floor((invoice.amountEgp / 100) * baseRate);

  const categoryRule = rules.find(
    (r) => r.ruleType === "CATEGORY_MULTIPLIER" && r.serviceCategory === invoice.serviceCategory
  );
  if (categoryRule) {
    points = Math.floor(points * categoryRule.multiplier);
  }

  const thresholdRules = rules.filter(
    (r) => r.ruleType === "THRESHOLD_BONUS" && invoice.amountEgp >= r.minInvoiceAmount
  );
  for (const tr of thresholdRules) {
    points += tr.bonusPoints;
  }

  const promoRule = rules.find(
    (r) =>
      r.ruleType === "PROMOTION" &&
      (!r.partnerId || r.partnerId === invoice.partnerId) &&
      invoice.amountEgp >= r.minInvoiceAmount
  );
  if (promoRule) {
    points += promoRule.bonusPoints;
  }

  return {
    points: Math.max(0, points),
    ruleVersion: `rules:${rules.map((r) => r.id).join(",") || "default"}`,
  };
}

export async function invoicesLoyaltyRoutes(app: FastifyInstance) {
  // 1. Upload Invoice (Customer or Partner; never credits points directly)
  app.post("/invoices", { preHandler: [requireRole("CUSTOMER", "PARTNER", "ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        customerId: z.string().optional(),
        vehicleId: z.string(),
        bookingId: z.string().optional(),
        providerName: z.string().min(2),
        invoiceNumber: z.string().min(1),
        invoiceDate: z.string(),
        amountEgp: z.number().positive(),
        serviceCategory: z.string().min(2),
        filePath: z.string().min(1),
        fileHash: z.string().optional(),
      })
      .parse(request.body);

    let customerId = body.customerId;
    let partnerId: string | null = null;

    if (request.user.accountType === "CUSTOMER") {
      customerId = request.user.customerId!;
      const owned = await prisma.vehicleOwnership.findFirst({
        where: { customerId, vehicleId: body.vehicleId, ownershipStatus: "ACTIVE" },
      });
      if (!owned) return reply.code(403).send({ error: "VEHICLE_ACCESS_DENIED" });
    } else if (request.user.accountType === "PARTNER") {
      partnerId = request.user.partnerId!;
      if (body.bookingId) {
        const booking = await prisma.booking.findUnique({ where: { id: body.bookingId } });
        if (!booking || booking.partnerId !== partnerId) {
          return reply.code(403).send({ error: "FORBIDDEN" });
        }
        customerId = booking.customerId;
      }
      if (!customerId) {
        const ownership = await prisma.vehicleOwnership.findFirst({
          where: { vehicleId: body.vehicleId, ownershipStatus: "ACTIVE" },
        });
        customerId = ownership?.customerId;
      }
    }

    if (!customerId) {
      return reply.code(400).send({ error: "CUSTOMER_REQUIRED", message: "Could not resolve customer for invoice" });
    }

    const effectiveFileHash = body.fileHash ?? sha256(`${body.filePath}:${body.invoiceNumber}:${body.amountEgp}`);

    // Duplicate detection: check same fileHash or same (providerName + invoiceNumber) already verified/pending
    const existingDup = await prisma.invoice.findFirst({
      where: {
        OR: [
          { fileHash: effectiveFileHash },
          {
            providerName: body.providerName,
            invoiceNumber: body.invoiceNumber,
            verificationStatus: { in: ["PENDING_REVIEW", "UNDER_REVIEW", "VERIFIED"] },
          },
        ],
      },
    });

    const invoice = await prisma.invoice.create({
      data: {
        customerId,
        vehicleId: body.vehicleId,
        partnerId,
        bookingId: body.bookingId,
        uploadedByUserId: request.user.userId,
        uploadedByRole: request.user.accountType,
        providerName: body.providerName,
        invoiceNumber: body.invoiceNumber,
        invoiceDate: new Date(body.invoiceDate),
        amountEgp: body.amountEgp,
        serviceCategory: body.serviceCategory,
        filePath: body.filePath,
        fileHash: effectiveFileHash,
        verificationStatus: "PENDING_REVIEW",
        isDuplicateSuspect: Boolean(existingDup),
      },
    });

    realtimeHub.publish({
      type: "invoice.submitted",
      targetRoles: ["ADMIN"],
      payload: { invoice },
    });

    return reply.code(201).send(invoice);
  });

  // 2. List Invoices (Role-scoped)
  app.get("/invoices", { preHandler: [authenticate] }, async (request) => {
    const { status } = request.query as { status?: string };
    const where: Record<string, unknown> = {};
    if (request.user.accountType === "CUSTOMER") {
      where.customerId = request.user.customerId;
    } else if (request.user.accountType === "PARTNER") {
      where.partnerId = request.user.partnerId;
    }
    if (status) where.verificationStatus = status;

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true } },
        partner: { select: { id: true, businessName: true } },
        reviews: { orderBy: { createdAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return { items: invoices };
  });

  // 3. Admin Review Invoice (Approve / Reject / Needs Info) — Atomic Idempotent Points Credit
  app.post("/invoices/:id/review", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        decision: z.enum(["VERIFIED", "REJECTED", "NEEDS_INFO"]),
        reason: z.string().optional(),
        notes: z.string().optional(),
      })
      .parse(request.body);

    try {
      const result = await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.findUnique({
          where: { id },
          include: { customer: true },
        });
        if (!invoice) throw { status: 404, error: "INVOICE_NOT_FOUND" };
        if (invoice.verificationStatus === "VERIFIED") {
          throw { status: 409, error: "ALREADY_VERIFIED", message: "Invoice already verified; duplicate points prevented" };
        }

        const updatedInvoice = await tx.invoice.update({
          where: { id },
          data: { verificationStatus: body.decision },
        });

        await tx.invoiceReview.create({
          data: {
            invoiceId: id,
            adminId: request.user.userId,
            decision: body.decision,
            reason: body.reason,
            notes: body.notes,
          },
        });

        let ledgerEntry = null;
        if (body.decision === "VERIFIED") {
          // Idempotency check: ensure no EARN entry exists for this invoice
          const existingEarn = await tx.pointsLedger.findFirst({
            where: { invoiceId: id, transactionType: "EARN" },
          });
          if (existingEarn) {
            throw { status: 409, error: "DUPLICATE_POINTS_BLOCKED", message: "Points already credited for this invoice" };
          }

          const { points, ruleVersion } = await calculatePointsForInvoice(tx, invoice);

          if (points > 0) {
            ledgerEntry = await tx.pointsLedger.create({
              data: {
                customerId: invoice.customerId,
                invoiceId: id,
                transactionType: "EARN",
                points,
                ruleVersion,
                reference: `PTS-INV-${id.slice(-8).toUpperCase()}`,
                reason: `Verified invoice ${invoice.invoiceNumber} (${invoice.amountEgp} EGP)`,
                actorId: request.user.userId,
              },
            });

            await tx.customer.update({
              where: { id: invoice.customerId },
              data: {
                pointsBalance: { increment: points },
                approvedPoints: { increment: points },
              },
            });
          }
        }

        return { updatedInvoice, ledgerEntry, customerUserId: invoice.customer.userId };
      });

      await recordAuditLog({
        actorId: request.user.userId,
        action: `INVOICE_${body.decision}`,
        entityType: "Invoice",
        entityId: id,
        afterData: { decision: body.decision, pointsCredited: result.ledgerEntry?.points ?? 0 },
      });

      await createNotification({
        userId: result.customerUserId,
        type: body.decision === "VERIFIED" ? "INVOICE_VERIFIED" : "INVOICE_REVIEWED",
        title:
          body.decision === "VERIFIED"
            ? `Invoice Verified (+${result.ledgerEntry?.points ?? 0} pts)`
            : `Invoice ${body.decision.replaceAll("_", " ")}`,
        titleAr:
          body.decision === "VERIFIED"
            ? `تم اعتماد الفاتورة (+${result.ledgerEntry?.points ?? 0} نقطة)`
            : `تحديث مراجعة الفاتورة`,
        body:
          body.decision === "VERIFIED"
            ? `Your invoice ${result.updatedInvoice.invoiceNumber} was verified. ${result.ledgerEntry?.points ?? 0} points credited.`
            : `Your invoice ${result.updatedInvoice.invoiceNumber} status: ${body.decision}. ${body.reason ?? ""}`,
        deepLink: "sterzo://rewards",
        referenceId: id,
      });

      realtimeHub.publish({
        type: "invoice.reviewed",
        targetUserIds: [result.customerUserId],
        targetRoles: ["ADMIN", "CUSTOMER"],
        payload: { invoice: result.updatedInvoice, ledgerEntry: result.ledgerEntry },
      });

      if (result.ledgerEntry) {
        realtimeHub.publish({
          type: "points.credited",
          targetUserIds: [result.customerUserId],
          payload: { points: result.ledgerEntry.points, invoiceId: id },
        });
      }

      return result;
    } catch (err: unknown) {
      const e = err as { status?: number; error?: string; message?: string };
      if (e?.status) return reply.code(e.status).send({ error: e.error, message: e.message });
      throw err;
    }
  });

  // 4. Customer Loyalty Summary
  app.get("/loyalty/summary", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const customerId = request.user.customerId!;
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    const ledger = await prisma.pointsLedger.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
    });
    const pendingInvoices = await prisma.invoice.findMany({
      where: { customerId, verificationStatus: { in: ["PENDING_REVIEW", "UNDER_REVIEW", "UPLOADED"] } },
    });
    const estimatedPendingPoints = pendingInvoices.reduce((acc, inv) => acc + Math.floor((inv.amountEgp / 100) * 10), 0);

    return {
      pointsBalance: customer?.pointsBalance ?? 0,
      approvedPoints: customer?.approvedPoints ?? 0,
      pendingPoints: estimatedPendingPoints,
      ledger,
    };
  });

  // 5. Loyalty Rules (Admin configurable)
  app.get("/loyalty/rules", { preHandler: [requireRole("ADMIN")] }, async () => {
    const rules = await prisma.loyaltyRule.findMany({ orderBy: { createdAt: "desc" } });
    return { items: rules };
  });

  app.post("/loyalty/rules", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        name: z.string().min(2),
        ruleType: z.enum(["BASE_RATE", "CATEGORY_MULTIPLIER", "THRESHOLD_BONUS", "PROMOTION"]),
        serviceCategory: z.string().optional(),
        partnerId: z.string().optional(),
        minInvoiceAmount: z.number().min(0).default(0),
        pointsPer100Egp: z.number().min(0).default(10),
        multiplier: z.number().min(0.1).default(1),
        bonusPoints: z.number().int().min(0).default(0),
        activeStatus: z.boolean().default(true),
      })
      .parse(request.body);

    const rule = await prisma.loyaltyRule.create({ data: body });
    return reply.code(201).send(rule);
  });

  app.patch("/loyalty/rules/:id", { preHandler: [requireRole("ADMIN")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        activeStatus: z.boolean().optional(),
        pointsPer100Egp: z.number().min(0).optional(),
        multiplier: z.number().min(0.1).optional(),
        bonusPoints: z.number().int().min(0).optional(),
      })
      .parse(request.body);
    return prisma.loyaltyRule.update({ where: { id }, data: body });
  });

  // 6. Admin Manual Points Adjustment
  app.post("/loyalty/adjust", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        customerId: z.string(),
        points: z.number().int().refine((n) => n !== 0, "Points delta cannot be zero"),
        reason: z.string().min(3),
      })
      .parse(request.body);

    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: body.customerId } });
      if (!customer) throw { status: 404, error: "CUSTOMER_NOT_FOUND" };
      if (customer.pointsBalance + body.points < 0) {
        throw { status: 400, error: "INSUFFICIENT_BALANCE", message: "Adjustment would result in negative balance" };
      }

      const ledger = await tx.pointsLedger.create({
        data: {
          customerId: body.customerId,
          transactionType: "ADJUSTMENT",
          points: body.points,
          reference: `PTS-ADJ-${Date.now()}`,
          reason: body.reason,
          actorId: request.user.userId,
        },
      });

      const updatedCustomer = await tx.customer.update({
        where: { id: body.customerId },
        data: { pointsBalance: { increment: body.points } },
      });

      return { ledger, pointsBalance: updatedCustomer.pointsBalance };
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: "POINTS_MANUAL_ADJUSTMENT",
      entityType: "Customer",
      entityId: body.customerId,
      afterData: body,
    });

    return reply.code(201).send(result);
  });

  // 7. Rewards Catalog & Redemption
  app.get("/rewards", async () => {
    const rewards = await prisma.reward.findMany({
      where: { activeStatus: true },
      orderBy: { pointsRequired: "asc" },
    });
    return { items: rewards };
  });

  app.post("/rewards", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        name: z.string().min(2),
        nameAr: z.string().optional(),
        description: z.string().optional(),
        rewardType: z.enum(["DISCOUNT", "FREE_SERVICE", "PARTNER_OFFER"]),
        pointsRequired: z.number().int().positive(),
        stockCount: z.number().int().positive().optional(),
      })
      .parse(request.body);
    const reward = await prisma.reward.create({ data: body });
    return reply.code(201).send(reward);
  });

  app.post("/rewards/:id/redeem", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const customerId = request.user.customerId!;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const reward = await tx.reward.findUnique({ where: { id } });
        if (!reward || !reward.activeStatus) {
          throw { status: 404, error: "REWARD_UNAVAILABLE", message: "Reward is not available" };
        }
        if (reward.stockCount !== null && reward.stockCount <= 0) {
          throw { status: 409, error: "REWARD_OUT_OF_STOCK" };
        }

        // Atomic balance check-and-decrement
        const updatedCustomer = await tx.customer.updateMany({
          where: {
            id: customerId,
            pointsBalance: { gte: reward.pointsRequired },
          },
          data: {
            pointsBalance: { decrement: reward.pointsRequired },
          },
        });

        if (updatedCustomer.count === 0) {
          throw { status: 400, error: "INSUFFICIENT_POINTS", message: "Not enough points to redeem this reward" };
        }

        if (reward.stockCount !== null) {
          await tx.reward.update({
            where: { id: reward.id },
            data: { stockCount: { decrement: 1 } },
          });
        }

        const code = `STZ-RWD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        const redemption = await tx.redemption.create({
          data: {
            customerId,
            rewardId: reward.id,
            pointsUsed: reward.pointsRequired,
            code,
            status: "PENDING",
          },
          include: { reward: true },
        });

        await tx.pointsLedger.create({
          data: {
            customerId,
            redemptionId: redemption.id,
            transactionType: "REDEEM",
            points: -reward.pointsRequired,
            reference: `PTS-RDM-${redemption.id.slice(-8).toUpperCase()}`,
            reason: `Redeemed: ${reward.name}`,
            actorId: request.user.userId,
          },
        });

        return redemption;
      });

      await createNotification({
        userId: request.user.userId,
        type: "REWARD_REDEEMED",
        title: "Reward Redeemed",
        titleAr: "تم استبدال المكافأة",
        body: `Your voucher code is ${result.code} for ${result.reward.name}.`,
        deepLink: "sterzo://rewards",
        referenceId: result.id,
      });

      realtimeHub.publish({
        type: "reward.redeemed",
        targetUserIds: [request.user.userId],
        payload: { redemption: result },
      });

      return reply.code(201).send(result);
    } catch (err: unknown) {
      const e = err as { status?: number; error?: string; message?: string };
      if (e?.status) return reply.code(e.status).send({ error: e.error, message: e.message });
      throw err;
    }
  });

  app.get("/redemptions", { preHandler: [authenticate] }, async (request) => {
    const where = request.user.accountType === "CUSTOMER" ? { customerId: request.user.customerId } : {};
    const items = await prisma.redemption.findMany({
      where,
      include: { reward: true, customer: { include: { user: { select: { name: true, phone: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    return { items };
  });
}
