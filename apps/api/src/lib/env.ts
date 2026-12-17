import crypto from "node:crypto";
import dotenv from "dotenv";
dotenv.config();

const nodeEnv = process.env.NODE_ENV ?? "development";

/**
 * A missing secret must never fall back to a value that is public in the repository.
 * In production we derive a private one from the database URL (itself a secret) so the
 * service stays up, and log a warning asking for a real one.
 */
function secret(name: "JWT_SECRET" | "SIGNED_URL_SECRET"): string {
  const value = process.env[name];
  if (value) return value;
  const production = nodeEnv === "production" || Boolean(process.env.VERCEL);
  if (!production) return `sterzo-development-only-${name}`;
  if (!process.env.DATABASE_URL) throw new Error(`${name} is required in production`);
  console.warn(`[config] ${name} is not set. Using a derived value; set ${name} in the environment.`);
  return crypto.createHash("sha256").update(`${name}:${process.env.DATABASE_URL}`).digest("hex");
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: secret("JWT_SECRET"),
  signedUrlSecret: secret("SIGNED_URL_SECRET"),
};
