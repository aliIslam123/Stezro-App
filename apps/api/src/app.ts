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
import { garageRoutes } from "./routes/garage.js";
import { bookingRoutes } from "./routes/bookings.js";
import { invoicesLoyaltyRoutes } from "./routes/invoicesLoyalty.js";
import { roadsideRoutes } from "./routes/roadside.js";
import { notificationsFilesRoutes } from "./routes/notificationsFiles.js";
import { partnerRoutes } from "./routes/partner.js";
import { adminRoutes } from "./routes/admin.js";
import { productRoutes } from "./routes/products.js";
import { supportRoutes } from "./routes/support.js";
import { careRoutes } from "./routes/care.js";
import { ApiError } from "./lib/errors.js";

export async function buildApp() {
  const app = Fastify({
    // The API runs behind a proxy in production; without this every visitor shares one IP and one rate limit.
    trustProxy: true,
    // Signed file links are longer than the default limit of 100 characters.
    maxParamLength: 1000,
    logger:
      env.nodeEnv === "test"
        ? false
        : {
            serializers: {
              // Realtime and file links carry a token in the URL. Keep it out of the logs.
              req: (req) => ({
                method: req.method,
                url: req.url.replace(/(token=|\/files\/signed\/)[^&]+/, "$1…"),
              }),
            },
          },
  });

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
    max: 400,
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
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message, messageAr: error.messageAr });
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid request",
        messageAr: "راجع البيانات المدخلة وحاول مرة أخرى",
        details: error.flatten(),
      });
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) {
      app.log.error(error);
    }
    return reply.code(statusCode).send({
      error: (error as { code?: string }).code ?? "INTERNAL_ERROR",
      // Internal details (SQL, stack hints) stay in the log.
      message: statusCode >= 500 ? "Something went wrong. Try again." : (error as Error).message,
      messageAr: statusCode === 429 ? "طلبات كثيرة. انتظر قليلًا ثم حاول مرة أخرى." : "حدث خطأ. حاول مرة أخرى.",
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
      await v1.register(garageRoutes);
      await v1.register(bookingRoutes);
      await v1.register(invoicesLoyaltyRoutes);
      await v1.register(roadsideRoutes);
      await v1.register(notificationsFilesRoutes);
      await v1.register(productRoutes);
      await v1.register(supportRoutes);
      await v1.register(careRoutes);
      await v1.register(partnerRoutes);
      await v1.register(adminRoutes);
    },
    { prefix: "/api/v1" }
  );

  return app;
}
