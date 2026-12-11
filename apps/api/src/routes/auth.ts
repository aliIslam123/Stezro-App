import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../lib/auth.js";
import { recordAuditLog } from "../lib/audit.js";

export async function authRoutes(app: FastifyInstance) {
  // 1. Email + Password Login
  app.post("/login", async (request, reply) => {
    const body = z
      .object({
        email: z.string().email(),
        password: z.string().min(6),
        portal: z.enum(["ADMIN", "PARTNER"]).optional(),
      })
      .parse(request.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase() },
      include: { partner: true, customer: true },
    });

    if (!user || !user.passwordHash) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "Invalid email or password" });
    }

    if (body.portal && user.accountType !== body.portal) {
      return reply.code(403).send({ error: "PORTAL_MISMATCH", message: `Account is not authorized for ${body.portal} portal` });
    }

    if (user.status !== "ACTIVE") {
      return reply.code(403).send({ error: "ACCOUNT_SUSPENDED", message: "Account is suspended" });
    }

    const token = app.jwt.sign({
      userId: user.id,
      accountType: user.accountType as "CUSTOMER" | "PARTNER" | "ADMIN",
      customerId: user.customer?.id,
      partnerId: user.partner?.id,
    });

    await recordAuditLog({
      actorId: user.id,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      afterData: { accountType: user.accountType },
    });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        accountType: user.accountType,
        preferredTheme: user.preferredTheme,
        preferredLocale: user.preferredLocale,
        partnerId: user.partner?.id,
        partnerName: user.partner?.businessName,
      },
    };
  });

  // 2. Current User Profile
  app.get("/me", { preHandler: [authenticate] }, async (request, reply) => {
    const user = await prisma.user.findUnique({
      where: { id: request.user.userId },
      include: { customer: true, partner: { include: { branches: true } } },
    });
    if (!user) return reply.code(404).send({ error: "NOT_FOUND" });

    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      accountType: user.accountType,
      preferredTheme: user.preferredTheme,
      preferredLocale: user.preferredLocale,
      pushEnabled: user.pushEnabled,
      customer: user.customer,
      partner: user.partner,
    };
  });

  // 3. Update Preferences / Profile
  app.patch("/me", { preHandler: [authenticate] }, async (request) => {
    const body = z
      .object({
        name: z.string().min(2).optional(),
        email: z.string().email().optional(),
        preferredTheme: z.enum(["dark", "light", "system"]).optional(),
        preferredLocale: z.enum(["en", "ar"]).optional(),
        pushEnabled: z.boolean().optional(),
      })
      .parse(request.body);

    const updated = await prisma.user.update({
      where: { id: request.user.userId },
      data: body,
    });

    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      preferredTheme: updated.preferredTheme,
      preferredLocale: updated.preferredLocale,
      pushEnabled: updated.pushEnabled,
    };
  });

  // 4. Register Device Token (FCM)
  app.post("/device-token", { preHandler: [authenticate] }, async (request) => {
    const body = z
      .object({
        token: z.string().min(10),
        platform: z.enum(["ios", "android", "web"]),
      })
      .parse(request.body);

    await prisma.deviceToken.upsert({
      where: { token: body.token },
      update: { userId: request.user.userId, platform: body.platform },
      create: { userId: request.user.userId, token: body.token, platform: body.platform },
    });

    return { success: true };
  });

  app.post("/logout", { preHandler: [authenticate] }, async () => {
    return { success: true };
  });
}
