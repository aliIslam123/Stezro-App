import { buildApp } from "./app.js";
import { env } from "./lib/env.js";

async function start() {
  const app = await buildApp();
  try {
    await app.listen({ port: env.port, host: "0.0.0.0" });
    console.log(`STERZO API running on http://localhost:${env.port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
