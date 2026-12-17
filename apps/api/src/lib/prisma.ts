import { PrismaClient } from "@prisma/client";

/**
 * Serverless-safe Prisma client.
 *
 * On Vercel every function instance opens its own pool. Prisma's default pool size
 * (num_cpus * 2 + 1) quickly exhausts Supabase's pooler ("EMAXCONNSESSION max clients
 * reached"). So on serverless we keep ONE connection per instance, and when the URL points
 * at Supabase's transaction pooler (port 6543) we enable PgBouncer mode (no prepared statements).
 * Explicit values already present in DATABASE_URL always win.
 */
function resolveDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw || !/^postgres(ql)?:\/\//.test(raw)) return raw;

  try {
    const url = new URL(raw);
    const serverless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

    if (serverless && !url.searchParams.has("connection_limit")) {
      url.searchParams.set("connection_limit", process.env.DATABASE_CONNECTION_LIMIT ?? "1");
    }
    if (url.port === "6543" && !url.searchParams.has("pgbouncer")) {
      url.searchParams.set("pgbouncer", "true");
    }
    if (serverless && !url.searchParams.has("pool_timeout")) {
      url.searchParams.set("pool_timeout", "20");
    }
    return url.toString();
  } catch {
    return raw;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const databaseUrl = resolveDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);

// Reuse one client across hot reloads and warm serverless invocations.
globalForPrisma.prisma = prisma;
