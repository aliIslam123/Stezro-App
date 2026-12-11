import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import fs from "node:fs";
import { ZodError } from "zod";
import { env } from "./lib/env.js";
import { authRoutes } from "./routes/auth.js";
import { activationRoutes } from "./routes/activation.js";
import { garageRoutes } from "./routes/garage.js";
import { bookingRoutes } from "./routes/bookings.js";
import { invoicesLoyaltyRoutes } from "./routes/invoicesLoyalty.js";
import { roadsideRoutes } from "./routes/roadside.js";
import { notificationsFilesRoutes } from "./routes/notificationsFiles.js";
import { partnerAdminRoutes } from "./routes/partnerAdmin.js";

export async function buildApp() {
  const app = Fastify({ logger: env.nodeEnv !== "test" });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(jwt, {
    secret: env.jwtSecret,
    sign: { expiresIn: "7d" },
  });

  await app.register(multipart, {
    limits: { fileSize: 15 * 1024 * 1024 },
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
  });

  // Serverless platforms (Vercel) only allow writes under /tmp.
  const publicStorageDir = process.env.PUBLIC_STORAGE_DIR
    ? path.resolve(process.env.PUBLIC_STORAGE_DIR)
    : process.env.VERCEL
      ? "/tmp/sterzo/storage/public"
      : path.resolve(process.cwd(), "storage/public");
  fs.mkdirSync(publicStorageDir, { recursive: true });
  await app.register(fastifyStatic, {
    root: publicStorageDir,
    prefix: "/public/",
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Invalid request payload",
        details: error.flatten(),
      });
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) {
      app.log.error(error);
    }
    return reply.code(statusCode).send({
      error: (error as { code?: string }).code ?? "INTERNAL_ERROR",
      message: (error as Error).message || "Unexpected server error",
    });
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "sterzo-api",
    timestamp: new Date().toISOString(),
  }));

  await app.register(
    async (v1) => {
      await v1.register(authRoutes, { prefix: "/auth" });
      await v1.register(activationRoutes, { prefix: "/vehicle-activation" });
      await v1.register(garageRoutes);
      await v1.register(bookingRoutes);
      await v1.register(invoicesLoyaltyRoutes);
      await v1.register(roadsideRoutes);
      await v1.register(notificationsFilesRoutes);
      await v1.register(partnerAdminRoutes);
    },
    { prefix: "/api/v1" }
  );

  return app;
}
