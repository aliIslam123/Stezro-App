import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../lib/auth.js";
import { recordAuditLog } from "../lib/audit.js";

export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

export function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase();
}

export async function authRoutes(app: FastifyInstance) {
  // 1. Username (or email) + Password Login
  app.post("/login", async (request, reply) => {
    const body = z
      .object({
        username: z.string().min(1).optional(),
        email: z.string().min(1).optional(),
        identifier: z.string().min(1).optional(),
        password: z.string().min(1),
        portal: z.enum(["ADMIN", "PARTNER", "CUSTOMER"]).optional(),
      })
      .refine((b) => b.username || b.email || b.identifier, {
        message: "username is required",
        path: ["username"],
      })
      .parse(request.body);

    const identifier = normalizeIdentifier(body.username ?? body.identifier ?? body.email ?? "");

    const user = await prisma.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }] },
      include: { partner: true, customer: true },
    });

    if (!user || !user.passwordHash) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "Invalid username or password" });
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      return reply.code(401).send({ error: "INVALID_CREDENTIALS", message: "Invalid username or password" });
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
      mustChangePassword: user.mustChangePassword,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        phone: user.phone,
        accountType: user.accountType,
        mustChangePassword: user.mustChangePassword,
        preferredTheme: user.preferredTheme,
        preferredLocale: user.preferredLocale,
        partnerId: user.partner?.id,
        partnerName: user.partner?.businessName,
      },
    };
  });

  // 1b. Change Password (required on first login with an admin-issued password)
  app.post("/change-password", { preHandler: [authenticate] }, async (request, reply) => {
    const body = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8, "New password must be at least 8 characters"),
        newUsername: z
          .string()
          .regex(USERNAME_PATTERN, "Username may contain letters, numbers, dots, dashes and underscores (3-32 chars)")
          .optional(),
      })
      .parse(request.body);

    const user = await prisma.user.findUnique({ where: { id: request.user.userId } });
    if (!user || !user.passwordHash) return reply.code(404).send({ error: "NOT_FOUND" });

    const valid = await bcrypt.compare(body.currentPassword, user.passwordHash);
    if (!valid) {
      return reply.code(400).send({ error: "INVALID_CURRENT_PASSWORD", message: "Current password is incorrect" });
    }
    if (body.currentPassword === body.newPassword) {
      return reply.code(400).send({ error: "PASSWORD_UNCHANGED", message: "New password must differ from the current one" });
    }

    let username = user.username;
    if (body.newUsername) {
      const desired = normalizeIdentifier(body.newUsername);
      if (desired !== user.username) {
        const taken = await prisma.user.findFirst({ where: { OR: [{ username: desired }, { email: desired }] } });
        if (taken && taken.id !== user.id) {
          return reply.code(409).send({ error: "USERNAME_TAKEN", message: "This username is already in use" });
        }
        username = desired;
      }
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        username,
        passwordHash: await bcrypt.hash(body.newPassword, 10),
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: user.id,
      afterData: { usernameChanged: username !== user.username },
    });

    return { success: true, username, mustChangePassword: false };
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
      username: user.username,
      phone: user.phone,
      email: user.email,
      mustChangePassword: user.mustChangePassword,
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
