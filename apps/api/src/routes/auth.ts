import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { authenticate, sha256 } from "../lib/auth.js";
import { getSmsProvider } from "../lib/sms.js";
import { recordAuditLog } from "../lib/audit.js";

const phoneSchema = z.string().regex(/^\+?[0-9]{10,15}$/, "Invalid mobile number");

export async function authRoutes(app: FastifyInstance) {
  // 1. Customer OTP Request
  app.post(
    "/otp/request",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const body = z.object({ phone: phoneSchema }).parse(request.body);
      const normalizedPhone = body.phone.startsWith("+") ? body.phone : `+20${body.phone.replace(/^0/, "")}`;

      const recent = await prisma.otpRequest.findFirst({
        where: { phone: normalizedPhone },
        orderBy: { createdAt: "desc" },
      });

      if (recent) {
        const elapsed = (Date.now() - recent.createdAt.getTime()) / 1000;
        if (elapsed < env.otpResendCooldownSeconds) {
          return reply.code(429).send({
            error: "OTP_COOLDOWN",
            message: `Please wait ${Math.ceil(env.otpResendCooldownSeconds - elapsed)}s before requesting another OTP`,
            retryAfterSeconds: Math.ceil(env.otpResendCooldownSeconds - elapsed),
          });
        }
      }

      const code = env.nodeEnv === "production" ? String(Math.floor(100000 + Math.random() * 900000)) : (env.devOtpBypassCode ?? "123456");
      const expiresAt = new Date(Date.now() + env.otpTtlSeconds * 1000);

      await prisma.otpRequest.create({
        data: {
          phone: normalizedPhone,
          codeHash: sha256(code),
          expiresAt,
        },
      });

      const sms = getSmsProvider();
      await sms.sendOtp(normalizedPhone, code);

      return {
        success: true,
        phone: normalizedPhone,
        expiresInSeconds: env.otpTtlSeconds,
        ...(env.nodeEnv !== "production" ? { devOtpHint: code } : {}),
      };
    }
  );

  // 2. Customer OTP Verify
  app.post("/otp/verify", async (request, reply) => {
    const body = z
      .object({
        phone: phoneSchema,
        code: z.string().length(6),
        name: z.string().min(2).optional(),
      })
      .parse(request.body);

    const normalizedPhone = body.phone.startsWith("+") ? body.phone : `+20${body.phone.replace(/^0/, "")}`;

    const otp = await prisma.otpRequest.findFirst({
      where: { phone: normalizedPhone, verifiedAt: null },
      orderBy: { createdAt: "desc" },
    });

    if (!otp) {
      return reply.code(400).send({ error: "OTP_NOT_FOUND", message: "No active OTP request found" });
    }

    if (otp.expiresAt < new Date()) {
      return reply.code(400).send({ error: "OTP_EXPIRED", message: "OTP has expired" });
    }

    if (otp.attempts >= env.otpMaxAttempts) {
      return reply.code(429).send({ error: "OTP_MAX_ATTEMPTS", message: "Maximum OTP attempts exceeded" });
    }

    if (sha256(body.code) !== otp.codeHash) {
      await prisma.otpRequest.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      return reply.code(400).send({ error: "OTP_INVALID", message: "Invalid verification code" });
    }

    await prisma.otpRequest.update({
      where: { id: otp.id },
      data: { verifiedAt: new Date() },
    });

    let user = await prisma.user.findUnique({
      where: { phone: normalizedPhone },
      include: { customer: true },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          name: body.name ?? "STERZO OWNER",
          phone: normalizedPhone,
          accountType: "CUSTOMER",
          customer: { create: {} },
        },
        include: { customer: true },
      });
    } else if (!user.customer) {
      const cust = await prisma.customer.create({ data: { userId: user.id } });
      user.customer = cust;
    }

    if (user.status !== "ACTIVE") {
      return reply.code(403).send({ error: "ACCOUNT_SUSPENDED", message: "Account is suspended" });
    }

    const token = app.jwt.sign({
      userId: user.id,
      accountType: "CUSTOMER",
      customerId: user.customer?.id,
    });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        accountType: user.accountType,
        preferredTheme: user.preferredTheme,
        preferredLocale: user.preferredLocale,
        pushEnabled: user.pushEnabled,
        customerId: user.customer?.id,
      },
    };
  });

  // 3. Admin & Partner Login (Email + Password)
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

  // 4. Current User Profile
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

  // 5. Update Preferences / Profile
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

  // 6. Register Device Token (FCM)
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
