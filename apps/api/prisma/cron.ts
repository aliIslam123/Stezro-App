import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma.js";

/**
 * Reminders must go out while nobody has the app open, so something has to call the server every minute.
 * The database does it with its own scheduler (pg_cron and pg_net, both part of Supabase).
 * The secret stays in the settings table; the scheduled job reads it from there.
 */
export async function setUpCron() {
  await prisma.appSetting.upsert({
    where: { key: "cron.secret" },
    update: {},
    create: { key: "cron.secret", value: crypto.randomBytes(32).toString("hex") },
  });
  if (process.env.VERCEL_ENV !== "production") return;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "stezro-app.vercel.app";
  if (!/^[\w.-]+$/.test(host)) return;
  const sql = [
    `CREATE EXTENSION IF NOT EXISTS pg_cron`,
    `CREATE EXTENSION IF NOT EXISTS pg_net`,
    `SELECT cron.schedule('sterzo-tick', '* * * * *', $job$
       SELECT net.http_post(
         url := 'https://${host}/api/v1/internal/tick',
         headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (SELECT value FROM public."AppSetting" WHERE key = 'cron.secret')),
         body := '{}'::jsonb,
         timeout_milliseconds := 25000)
     $job$)::text`,
    `SELECT cron.schedule('sterzo-tick-log', '0 3 * * *', $job$ DELETE FROM cron.job_run_details WHERE end_time < now() - interval '2 days' $job$)::text`,
  ];
  try {
    for (const statement of sql) {
      if (statement.startsWith("SELECT")) await prisma.$queryRawUnsafe(statement);
      else await prisma.$executeRawUnsafe(statement);
    }
    console.log("Reminder clock is set: every minute.");
  } catch (e) {
    // The deployment is still good. The clock then also advances whenever somebody opens the app.
    console.error(`[seed] The reminder clock could not be set: ${(e as Error).message}`);
  }
}
