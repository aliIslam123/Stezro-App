import crypto from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "./env.js";

export interface JwtUserPayload {
  userId: string;
  accountType: "CUSTOMER" | "PARTNER" | "ADMIN";
  customerId?: string;
  partnerId?: string;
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

export function signFileAccessToken(filePath: string, expiresInSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const payload = Buffer.from(JSON.stringify({ filePath, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", env.signedUrlSecret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyFileAccessToken(token: string): { filePath: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", env.signedUrlSecret).update(payload).digest("base64url");
  if (sig !== expectedSig) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { filePath: string; exp: number };
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { filePath: parsed.filePath };
  } catch {
    return null;
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({ error: "UNAUTHORIZED", message: "Authentication required" });
  }
}

export function requireRole(...roles: Array<"CUSTOMER" | "PARTNER" | "ADMIN">) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "UNAUTHORIZED", message: "Authentication required" });
    }
    if (!roles.includes(request.user.accountType)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "Insufficient permissions for this resource" });
    }
  };
}
