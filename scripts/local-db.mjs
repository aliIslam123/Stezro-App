// Runs a real PostgreSQL server for local development, no Docker or system install needed.
// Data lives in apps/api/.local-db and survives restarts. Stop with Ctrl+C.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databaseDir = path.join(root, "apps/api/.local-db");
const port = Number(process.env.LOCAL_DB_PORT ?? 5433);
const database = process.env.LOCAL_DB_NAME ?? "sterzo_dev";

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "sterzo",
  password: "sterzo_local",
  port,
  persistent: true,
  // Same encoding as production, whatever the Windows locale is (Arabic text needs UTF-8).
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  onLog: () => {},
});

if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) {
  await pg.initialise();
}
await pg.start();
for (const name of [database, `${database}_test`]) {
  try {
    await pg.createDatabase(name);
  } catch {
    // Already there from a previous run.
  }
}
console.log(`PostgreSQL is ready on 127.0.0.1:${port} (database "${database}")`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
