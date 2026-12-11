import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { authenticate, signFileAccessToken, verifyFileAccessToken } from "../lib/auth.js";
import { realtimeHub } from "../lib/realtime.js";

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "video/mp4",
]);

// Serverless platforms (Vercel) only allow writes under /tmp. Files there are ephemeral:
// connect object storage (S3/Supabase Storage) before relying on uploads in production.
const STORAGE_ROOT = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : process.env.VERCEL
    ? "/tmp/sterzo/storage"
    : path.resolve(process.cwd(), "storage");

export async function notificationsFilesRoutes(app: FastifyInstance) {
  // 1. Notifications
  app.get("/notifications", { preHandler: [authenticate] }, async (request) => {
    const items = await prisma.notification.findMany({
      where: { userId: request.user.userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const unreadCount = await prisma.notification.count({
      where: { userId: request.user.userId, readAt: null },
    });
    return { items, unreadCount };
  });

  app.patch("/notifications/:id/read", { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing || existing.userId !== request.user.userId) {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    return prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  });

  app.post("/notifications/read-all", { preHandler: [authenticate] }, async (request) => {
    await prisma.notification.updateMany({
      where: { userId: request.user.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true };
  });

  // 2. Secure File Upload (Private by default for invoices/documents)
  app.post("/files/upload", { preHandler: [authenticate] }, async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply.code(400).send({ error: "NO_FILE", message: "No file uploaded" });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return reply.code(400).send({ error: "INVALID_MIME_TYPE", message: `Unsupported file type: ${file.mimetype}` });
    }

    const buffer = await file.toBuffer();
    const maxBytes = 15 * 1024 * 1024;
    if (buffer.length > maxBytes) {
      return reply.code(400).send({ error: "FILE_TOO_LARGE", message: "Maximum file size is 15MB" });
    }

    const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
    const ext = path.extname(file.filename || "").replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
    const safeName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
    const privateDir = path.join(STORAGE_ROOT, "private");
    fs.mkdirSync(privateDir, { recursive: true });
    const fullPath = path.join(privateDir, safeName);
    fs.writeFileSync(fullPath, buffer);

    const relativePath = `private/${safeName}`;
    const signedToken = signFileAccessToken(relativePath, 3600);

    return reply.code(201).send({
      filePath: relativePath,
      fileHash,
      mimeType: file.mimetype,
      sizeBytes: buffer.length,
      signedUrl: `/api/v1/files/signed/${signedToken}`,
    });
  });

  // 3. Signed Temporary URL Download (Never exposes raw directory paths)
  app.get("/files/signed/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const verified = verifyFileAccessToken(token);
    if (!verified) {
      return reply.code(403).send({ error: "INVALID_OR_EXPIRED_URL" });
    }

    const resolved = path.resolve(STORAGE_ROOT, verified.filePath);
    if (!resolved.startsWith(STORAGE_ROOT) || !fs.existsSync(resolved)) {
      return reply.code(404).send({ error: "FILE_NOT_FOUND" });
    }

    return reply.sendFile(path.basename(resolved), path.dirname(resolved));
  });

  // 4. Real-Time SSE Stream (supports ?token= for EventSource clients)
  app.get("/realtime/stream", async (request, reply) => {
    const { token } = request.query as { token?: string };
    let user;
    try {
      if (token) {
        user = app.jwt.verify<{ userId: string; accountType: "CUSTOMER" | "PARTNER" | "ADMIN"; partnerId?: string }>(token);
      } else {
        await request.jwtVerify();
        user = request.user;
      }
    } catch {
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ userId: user.userId, role: user.accountType })}\n\n`);

    const clientId = `${user.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    realtimeHub.addClient({
      id: clientId,
      userId: user.userId,
      role: user.accountType,
      partnerId: user.partnerId,
      reply,
    });

    const keepAlive = setInterval(() => {
      try {
        reply.raw.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    request.raw.on("close", () => {
      clearInterval(keepAlive);
      realtimeHub.removeClient(clientId);
    });

    return reply;
  });
}
