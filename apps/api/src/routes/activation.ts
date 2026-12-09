import type { FastifyInstance } from "fastify";
import QRCode from "qrcode";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { generateSecureToken, requireRole, sha256 } from "../lib/auth.js";
import { createNotification, recordAuditLog } from "../lib/audit.js";

export async function activationRoutes(app: FastifyInstance) {
  // Customer: Verify & Activate Vehicle via QR Token
  app.post("/qr/verify", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const body = z.object({ token: z.string().min(8) }).parse(request.body);
    const customerId = request.user.customerId;
    if (!customerId) {
      return reply.code(403).send({ error: "CUSTOMER_REQUIRED" });
    }

    const tokenHash = sha256(body.token.trim());

    try {
      const result = await prisma.$transaction(async (tx) => {
        const qr = await tx.qrActivationToken.findUnique({
          where: { tokenHash },
          include: { vehicle: true },
        });

        if (!qr) {
          throw { status: 404, error: "QR_INVALID", message: "Invalid activation QR code" };
        }
        if (qr.revokedAt) {
          throw { status: 400, error: "QR_REVOKED", message: "This activation code has been revoked" };
        }
        if (qr.usedAt) {
          throw { status: 409, error: "QR_ALREADY_USED", message: "This vehicle activation code has already been used" };
        }
        if (qr.expiresAt < new Date()) {
          throw { status: 400, error: "QR_EXPIRED", message: "This activation code has expired" };
        }

        // Mark token as used atomically (where usedAt is null protects against race condition)
        const updatedToken = await tx.qrActivationToken.updateMany({
          where: { id: qr.id, usedAt: null, revokedAt: null },
          data: { usedAt: new Date(), usedByCustomerId: customerId },
        });
        if (updatedToken.count === 0) {
          throw { status: 409, error: "QR_ALREADY_USED", message: "Activation token already consumed" };
        }

        const existingOwnership = await tx.vehicleOwnership.findFirst({
          where: { customerId, vehicleId: qr.vehicleId, ownershipStatus: "ACTIVE" },
        });

        if (!existingOwnership) {
          await tx.vehicleOwnership.create({
            data: {
              customerId,
              vehicleId: qr.vehicleId,
              ownershipStatus: "ACTIVE",
            },
          });
        }

        const vehicle = await tx.vehicle.update({
          where: { id: qr.vehicleId },
          data: { status: "ACTIVE" },
        });

        return { vehicle, qrId: qr.id };
      });

      await recordAuditLog({
        actorId: request.user.userId,
        action: "VEHICLE_QR_ACTIVATED",
        entityType: "Vehicle",
        entityId: result.vehicle.id,
        afterData: { sterzoId: result.vehicle.sterzoId, qrId: result.qrId },
      });

      await createNotification({
        userId: request.user.userId,
        type: "OWNERSHIP_ACTIVATED",
        title: "Vehicle Activated in Your Garage",
        titleAr: "تم تفعيل سيارتك في الجراج",
        body: `${result.vehicle.make} ${result.vehicle.model} (${result.vehicle.sterzoId}) is now linked to your account.`,
        bodyAr: `تم ربط ${result.vehicle.make} ${result.vehicle.model} (${result.vehicle.sterzoId}) بحسابك بنجاح.`,
        deepLink: `sterzo://garage`,
        referenceId: result.vehicle.id,
      });

      return {
        activated: true,
        vehicle: {
          id: result.vehicle.id,
          sterzoId: result.vehicle.sterzoId,
          make: result.vehicle.make,
          model: result.vehicle.model,
          year: result.vehicle.year,
        },
      };
    } catch (err: unknown) {
      const e = err as { status?: number; error?: string; message?: string };
      if (e?.status) {
        return reply.code(e.status).send({ error: e.error, message: e.message });
      }
      throw err;
    }
  });

  // Admin: Generate QR Activation Token for a Vehicle
  app.post("/admin/qr/generate", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const body = z
      .object({
        vehicleId: z.string(),
        expiresInDays: z.number().int().min(1).max(365).default(30),
      })
      .parse(request.body);

    const vehicle = await prisma.vehicle.findUnique({ where: { id: body.vehicleId } });
    if (!vehicle) return reply.code(404).send({ error: "VEHICLE_NOT_FOUND" });

    const rawToken = `STZ-QR-${generateSecureToken(12).toUpperCase()}`;
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + body.expiresInDays * 86400 * 1000);

    const qrRecord = await prisma.qrActivationToken.create({
      data: {
        vehicleId: vehicle.id,
        tokenHash,
        tokenPreview: `${rawToken.slice(0, 10)}...${rawToken.slice(-4)}`,
        expiresAt,
      },
    });

    const deepLinkPayload = `sterzo://activate?token=${rawToken}`;
    const qrDataUrl = await QRCode.toDataURL(deepLinkPayload, { width: 320, margin: 2 });

    await recordAuditLog({
      actorId: request.user.userId,
      action: "QR_TOKEN_GENERATED",
      entityType: "QrActivationToken",
      entityId: qrRecord.id,
      afterData: { vehicleId: vehicle.id, expiresAt },
    });

    return {
      id: qrRecord.id,
      vehicleId: vehicle.id,
      sterzoId: vehicle.sterzoId,
      rawToken,
      tokenPreview: qrRecord.tokenPreview,
      deepLinkPayload,
      qrDataUrl,
      expiresAt: qrRecord.expiresAt,
    };
  });

  // Admin: List QR Tokens
  app.get("/admin/qr", { preHandler: [requireRole("ADMIN")] }, async () => {
    const tokens = await prisma.qrActivationToken.findMany({
      include: { vehicle: { select: { id: true, sterzoId: true, make: true, model: true, year: true } } },
      orderBy: { createdAt: "desc" },
    });
    return { items: tokens };
  });

  // Admin: Revoke unused QR Token
  app.post("/admin/qr/:id/revoke", { preHandler: [requireRole("ADMIN")] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.qrActivationToken.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: "NOT_FOUND" });
    if (existing.usedAt) return reply.code(400).send({ error: "ALREADY_USED", message: "Cannot revoke a used token" });

    const updated = await prisma.qrActivationToken.update({
      where: { id },
      data: { revokedAt: new Date() },
    });

    await recordAuditLog({
      actorId: request.user.userId,
      action: "QR_TOKEN_REVOKED",
      entityType: "QrActivationToken",
      entityId: id,
    });

    return updated;
  });
}
