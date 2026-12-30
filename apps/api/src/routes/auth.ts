import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, authenticateAny, type AccountType } from "../lib/auth.js";
import { notifyAdmins, recordAuditLog } from "../lib/audit.js";
import { fail } from "../lib/errors.js";
import { getSettings } from "../lib/settings.js";
import { reference } from "../lib/reference.js";

export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;
const MAX_FAILED_LOGINS = 6;
const LOCK_MINUTES = 15;
// Compared when the username is unknown, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync("no-such-account", 10);

export function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase();
}

const DEFAULT_PREFS = { maintenance: true, mileage: true, coverage: true, pulse: true };
const strictLimit = { rateLimit: { max: 20, timeWindow: "1 minute" } };

export async function authRoutes(app: FastifyInstance) {
  app.post("/login", { config: strictLimit }, async (request) => {
    const body = z
      .object({
        username: z.string().min(1).optional(),
        email: z.string().min(1).optional(),
        identifier: z.string().min(1).optional(),
        password: z.string().min(1),
        portal: z.enum(["ADMIN", "PARTNER", "CUSTOMER"]).optional(),
      })
      .refine((b) => b.username || b.email || b.identifier, { message: "username is required", path: ["username"] })
      .parse(request.body);

    const identifier = normalizeIdentifier(body.username ?? body.identifier ?? body.email ?? "");
    const user = await prisma.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }] },
      include: { partner: true, customer: true },
    });

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      fail(
        429,
        "TOO_MANY_ATTEMPTS",
        `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`,
        `محاولات كثيرة. حاول مرة أخرى بعد ${LOCK_MINUTES} دقيقة.`
      );
    }

    const valid = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.passwordHash || !valid) {
      if (user) {
        const { failedLoginCount } = await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: { increment: 1 } },
        });
        if (failedLoginCount >= MAX_FAILED_LOGINS) {
          await prisma.user.update({
            where: { id: user.id },
            data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
          });
        }
      }
      fail(401, "INVALID_CREDENTIALS", "Incorrect username or password", "اسم المستخدم أو كلمة المرور غير صحيحة");
    }
    const account = user!;

    if (body.portal && account.accountType !== body.portal) {
      fail(403, "PORTAL_MISMATCH", "This account cannot sign in here", "هذا الحساب لا يمكنه الدخول من هنا");
    }
    if (account.status !== "ACTIVE") {
      fail(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact Sterzo.", "هذا الحساب موقوف. تواصل مع ستيرزو.");
    }
    if (account.failedLoginCount > 0 || account.lockedUntil) {
      await prisma.user.update({ where: { id: account.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    }

    const token = app.jwt.sign({
      userId: account.id,
      accountType: account.accountType as AccountType,
      customerId: account.customer?.id,
      partnerId: account.partner?.id,
      v: account.tokenVersion,
    });

    await recordAuditLog({
      actorId: account.id,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: account.id,
      afterData: { accountType: account.accountType },
    });

    return {
      token,
      mustChangePassword: account.mustChangePassword,
      user: {
        id: account.id,
        name: account.name,
        username: account.username,
        email: account.email,
        phone: account.phone,
        accountType: account.accountType,
        mustChangePassword: account.mustChangePassword,
        preferredTheme: account.preferredTheme,
        preferredLocale: account.preferredLocale,
        partnerId: account.partner?.id,
        partnerName: account.partner?.businessName,
      },
    };
  });

  // Same answer whether or not the account exists.
  app.post("/recovery", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const body = z.object({ username: z.string().trim().min(1).max(120) }).parse(request.body);
    const identifier = normalizeIdentifier(body.username);
    const user = await prisma.user.findFirst({ where: { OR: [{ username: identifier }, { email: identifier }] } });
    if (user) {
      const open = await prisma.supportRequest.findFirst({ where: { userId: user.id, type: "RECOVERY", status: "OPEN" } });
      if (!open) {
        await prisma.supportRequest.create({
          data: { reference: reference("SUP"), type: "RECOVERY", userId: user.id, username: user.username },
        });
        await notifyAdmins({
          type: "SUPPORT_REQUEST",
          title: "Account recovery requested",
          titleAr: "طلب استعادة حساب",
          body: `${user.name} asked to recover access.`,
          bodyAr: `${user.name} طلب استعادة الدخول للحساب.`,
          deepLink: "/customers?tab=requests",
        });
      }
    }
    return { success: true };
  });

  app.post("/change-password", { preHandler: [authenticateAny], config: strictLimit }, async (request) => {
    const body = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8, "New password must be at least 8 characters").max(128),
        newUsername: z
          .string()
          .regex(USERNAME_PATTERN, "Username may contain letters, numbers, dots, dashes and underscores (3-32 chars)")
          .optional(),
      })
      .parse(request.body);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: request.user.userId },
      include: { customer: true, partner: true },
    });
    if (!(await bcrypt.compare(body.currentPassword, user.passwordHash ?? DUMMY_HASH))) {
      fail(400, "INVALID_CURRENT_PASSWORD", "Current password is incorrect", "كلمة المرور الحالية غير صحيحة");
    }
    if (body.currentPassword === body.newPassword) {
      fail(400, "PASSWORD_UNCHANGED", "Choose a password you have not used here", "اختر كلمة مرور مختلفة عن الحالية");
    }

    let username = user.username;
    if (body.newUsername) {
      const desired = normalizeIdentifier(body.newUsername);
      if (desired !== user.username) {
        const taken = await prisma.user.findFirst({ where: { OR: [{ username: desired }, { email: desired }] } });
        if (taken && taken.id !== user.id) {
          fail(409, "USERNAME_TAKEN", "This username is already in use", "اسم المستخدم مستخدم بالفعل");
        }
        username = desired;
      }
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        username,
        passwordHash: await bcrypt.hash(body.newPassword, 10),
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    });
    await recordAuditLog({
      actorId: user.id,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: user.id,
      afterData: { usernameChanged: username !== user.username },
    });

    // Other devices are signed out; this one continues with the new token.
    const token = app.jwt.sign({
      userId: user.id,
      accountType: user.accountType as AccountType,
      customerId: user.customer?.id,
      partnerId: user.partner?.id,
      v: updated.tokenVersion,
    });
    return { success: true, token, username, mustChangePassword: false };
  });

  app.get("/me", { preHandler: [authenticateAny] }, async (request) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: request.user.userId },
      include: {
        customer: { include: { _count: { select: { ownerships: { where: { ownershipStatus: "ACTIVE" } } } } } },
        partner: { include: { branches: true }, omit: { commissionPct: true } },
      },
    });
    const settings = await getSettings();
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      phone: user.phone,
      email: user.email,
      mustChangePassword: user.mustChangePassword,
      accountType: user.accountType,
      staffRole: user.accountType === "ADMIN" ? user.staffRole : undefined,
      preferredTheme: user.preferredTheme,
      preferredLocale: user.preferredLocale,
      pushEnabled: user.pushEnabled,
      notificationPrefs: { ...DEFAULT_PREFS, ...JSON.parse(user.notificationPrefs || "{}") },
      vehicleCount: user.customer?._count.ownerships ?? 0,
      privilegesEnabled: settings.privilegesEnabled,
      customer: user.customer && {
        id: user.customer.id,
        city: user.customer.city,
      },
      partner: user.partner,
    };
  });

  app.patch("/me", { preHandler: [authenticateAny] }, async (request) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        email: z.string().email().toLowerCase().optional(),
        phone: z.string().trim().regex(/^\+?[0-9 ]{8,16}$/, "Enter a valid phone number").optional(),
        preferredTheme: z.enum(["dark", "light", "system"]).optional(),
        preferredLocale: z.enum(["en", "ar"]).optional(),
        pushEnabled: z.boolean().optional(),
        notificationPrefs: z
          .object({ maintenance: z.boolean(), mileage: z.boolean(), coverage: z.boolean(), pulse: z.boolean() })
          .partial()
          .optional(),
      })
      .parse(request.body);
    const { notificationPrefs, ...fields } = body;

    const taken =
      fields.email || fields.phone
        ? await prisma.user.findFirst({
            where: {
              id: { not: request.user.userId },
              OR: [
                ...(fields.email ? [{ email: fields.email }, { username: fields.email }] : []),
                ...(fields.phone ? [{ phone: fields.phone }] : []),
              ],
            },
          })
        : null;
    if (taken) fail(409, "CONTACT_TAKEN", "This email or phone belongs to another account", "البريد أو الهاتف مستخدم في حساب آخر");

    const current = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    const updated = await prisma.user.update({
      where: { id: current.id },
      data: {
        ...fields,
        ...(notificationPrefs
          ? { notificationPrefs: JSON.stringify({ ...JSON.parse(current.notificationPrefs || "{}"), ...notificationPrefs }) }
          : {}),
      },
    });
    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      preferredTheme: updated.preferredTheme,
      preferredLocale: updated.preferredLocale,
      pushEnabled: updated.pushEnabled,
      notificationPrefs: { ...DEFAULT_PREFS, ...JSON.parse(updated.notificationPrefs || "{}") },
    };
  });

  app.post("/device-token", { preHandler: [authenticate] }, async (request) => {
    const body = z.object({ token: z.string().min(10), platform: z.enum(["ios", "android", "web"]), locale: z.enum(["en", "ar"]).default("en") }).parse(request.body);
    const data = { userId: request.user.userId, platform: body.platform, locale: body.locale, sessionVersion: request.user.v ?? 0 };
    await prisma.deviceToken.upsert({ where: { token: body.token }, update: data, create: { ...data, token: body.token } });
    return { success: true };
  });

  app.post("/logout", { preHandler: [authenticateAny] }, async () => ({ success: true }));

  app.post("/logout-all", { preHandler: [authenticateAny] }, async (request) => {
    await prisma.user.update({ where: { id: request.user.userId }, data: { tokenVersion: { increment: 1 } } });
    return { success: true };
  });
}
