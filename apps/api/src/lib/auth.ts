import crypto from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "./env.js";
import { fail } from "./errors.js";
import { prisma } from "./prisma.js";

export type AccountType = "CUSTOMER" | "PARTNER" | "ADMIN";

export interface JwtUserPayload {
  userId: string;
  accountType: AccountType;
  customerId?: string;
  partnerId?: string;
  /** Must match User.tokenVersion; bumping the column signs out every device. */
  v?: number;
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: JwtUserPayload;
    user: JwtUserPayload;
  }
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function generateSecureToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("hex");
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", env.signedUrlSecret).update(payload).digest("base64url");
}

/** Expiry is rounded to the hour so the URL stays stable and images can be cached. */
export function signFileAccessToken(filePath: string): string {
  const hour = 3600;
  const exp = (Math.floor(Date.now() / 1000 / hour) + 2) * hour;
  const payload = Buffer.from(JSON.stringify({ filePath, exp })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyFileAccessToken(token: string): { filePath: string } | null {
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { filePath: string; exp: number };
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { filePath: parsed.filePath };
  } catch {
    return null;
  }
}

const unauthorized = () => fail(401, "UNAUTHORIZED", "Please sign in again", "من فضلك سجّل الدخول مرة أخرى");

/** Checks the token against the database, so suspension and password changes apply at once. */
export async function assertLiveSession(payload: JwtUserPayload) {
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { status: true, tokenVersion: true, mustChangePassword: true, staffRole: true },
  });
  if (!user || user.status !== "ACTIVE" || user.tokenVersion !== (payload.v ?? 0)) unauthorized();
  return user!;
}

async function verify(request: FastifyRequest, allowTemporaryPassword: boolean) {
  try {
    await request.jwtVerify();
  } catch {
    unauthorized();
  }
  const user = await assertLiveSession(request.user);
  if (user.mustChangePassword && !allowTemporaryPassword) {
    fail(403, "PASSWORD_CHANGE_REQUIRED", "Set your own password to continue", "اختر كلمة مرور خاصة بك للمتابعة");
  }
  if (request.user.accountType === "ADMIN" && !staffMay(user.staffRole, request.method, request.url)) {
    fail(403, "STAFF_ROLE", "Your role does not include this page", "دورك لا يشمل هذه الصفحة");
  }
}

const ANY_STAFF = /^\/(auth|notifications|files|realtime)\b/;
const CONTENT = /^\/admin\/(overview|articles|media|vehicles\/[^/]+\/media)\b/;
const OWNER_ONLY = /^\/(loyalty|rewards|redemptions|admin\/(staff|settings|reconciliation|audit-logs))\b/;

/** FULL runs everything. OPERATIONS runs the daily work. CONTENT writes articles and manages photos. */
export function staffMay(role: string, method: string, url: string): boolean {
  if (role === "FULL") return true;
  const path = url.replace(/^\/api\/v1/, "").split("?")[0];
  if (ANY_STAFF.test(path)) return true;
  if (role === "CONTENT") return CONTENT.test(path) || (method === "GET" && /^\/admin\/vehicles\b/.test(path));
  if (OWNER_ONLY.test(path)) return false;
  return !(path.startsWith("/admin/partners") && method !== "GET");
}

/** For the few account routes a temporary password may still reach. */
export async function authenticateAny(request: FastifyRequest, _reply: FastifyReply) {
  await verify(request, true);
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  await verify(request, false);
}

export function requireRole(...roles: AccountType[]) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    await verify(request, false);
    if (!roles.includes(request.user.accountType)) {
      fail(403, "FORBIDDEN", "Insufficient permissions for this resource", "ليس لديك صلاحية لهذا الإجراء");
    }
  };
}
