import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { assertLiveSession, authenticate, requireRole, verifyFileAccessToken, type JwtUserPayload } from "../lib/auth.js";
import { fileUrl, uploadFolder } from "../lib/files.js";
import { DAY } from "../lib/ownership.js";
import { isQuiet, lastRun, tick } from "../lib/schedule.js";
import { getSettings } from "../lib/settings.js";
import { realtimeHub } from "../lib/realtime.js";
import { getObject, putObject } from "../lib/storage.js";

const EXTENSION: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "video/mp4": ".mp4",
};

/** Checks the first bytes, because the declared type is only what the client says. */
function matchesType(data: Buffer, mime: string): boolean {
  const head = data.subarray(0, 12).toString("latin1");
  switch (mime) {
    case "image/jpeg":
      return data[0] === 0xff && data[1] === 0xd8;
    case "image/png":
      return head.startsWith("\x89PNG");
    case "image/webp":
      return head.startsWith("RIFF") && head.slice(8, 12) === "WEBP";
    case "application/pdf":
      return head.startsWith("%PDF");
    case "video/mp4":
      return head.slice(4, 8) === "ftyp";
    default:
      return false;
  }
}

export async function notificationsFilesRoutes(app: FastifyInstance) {
  // 1. Notifications
  app.get("/notifications", { preHandler: [authenticate] }, async (request) => {
    const userId = request.user.userId;
    // The database's clock normally does this. If it ever stops, opening the app catches up.
    const last = await lastRun();
    if (!last || Date.now() - Date.parse(last.at) > 10 * 60_000) await tick().catch((e) => request.log.error(e, "schedule catch-up failed"));
    const [actions, items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId, isAction: true, resolvedAt: null },
        orderBy: [{ priority: "asc" }, { createdAt: "desc" }, { id: "asc" }],
        take: 30,
      }),
      prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 60 }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    // What still needs an answer comes first, read or not. The rest is newest first.
    const waiting = new Set(actions.map((n) => n.id));
    return {
      items: [...actions, ...items.filter((n) => !waiting.has(n.id))].map((n) => ({ ...n, needsAction: waiting.has(n.id) })),
      unreadCount,
      actionCount: actions.length,
    };
  });

  /** New messages for the phone's own notification area. Each one is handed over once. */
  app.post("/notifications/alerts", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const userId = request.user.userId;
    const [user, settings] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pushEnabled: true, preferredLocale: true } }),
      getSettings(),
    ]);
    if (!user.pushEnabled) return { items: [] };
    const quiet = isQuiet(settings.quietFrom, settings.quietTo);
    const fresh = await prisma.notification.findMany({
      where: {
        userId,
        alertedAt: null,
        readAt: null,
        createdAt: { gt: new Date(Date.now() - DAY) },
        // At night only what cannot wait: help on the road, an appointment soon, a time the owner chose.
        ...(quiet
          ? { OR: [{ priority: 1 }, { type: { in: ["ROADSIDE_UPDATED", "BOOKING_REMINDER", "PERSONAL_REMINDER"] } }] }
          : { priority: { lte: 3 } }),
      },
      orderBy: { createdAt: "asc" },
      take: 5,
    });
    const items = [];
    for (const n of fresh) {
      const taken = await prisma.notification.updateMany({ where: { id: n.id, alertedAt: null }, data: { alertedAt: new Date() } });
      if (taken.count) items.push({ id: n.id, type: n.type, priority: n.priority, title: n.title, titleAr: n.titleAr, body: n.body, bodyAr: n.bodyAr, deepLink: n.deepLink });
    }
    return { items };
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
    if (!EXTENSION[file.mimetype]) {
      return reply.code(400).send({ error: "INVALID_MIME_TYPE", message: `Unsupported file type: ${file.mimetype}` });
    }

    const buffer = await file.toBuffer();
    if (!matchesType(buffer, file.mimetype)) {
      return reply.code(400).send({ error: "INVALID_FILE", message: "This file is damaged or not the type it claims to be", messageAr: "الملف تالف أو نوعه غير صحيح" });
    }
    const maxBytes = 15 * 1024 * 1024;
    if (buffer.length > maxBytes) {
      return reply.code(400).send({ error: "FILE_TOO_LARGE", message: "Maximum file size is 15MB" });
    }

    const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
    const safeName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${EXTENSION[file.mimetype]}`;
    const relativePath = `${uploadFolder(request.user.userId)}/${safeName}`;
    await putObject(relativePath, buffer, file.mimetype);

    return reply.code(201).send({
      filePath: relativePath,
      fileHash,
      mimeType: file.mimetype,
      sizeBytes: buffer.length,
      signedUrl: fileUrl(relativePath),
    });
  });

  // 3. Signed Temporary URL Download (Never exposes raw directory paths)
  app.get("/files/signed/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const verified = verifyFileAccessToken(token);
    if (!verified) {
      return reply.code(403).send({ error: "INVALID_OR_EXPIRED_URL" });
    }

    let object;
    try {
      object = await getObject(verified.filePath);
    } catch {
      object = null;
    }
    if (!object) {
      return reply.code(404).send({ error: "FILE_NOT_FOUND" });
    }

    reply
      .header("Content-Type", object.contentType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Accept-Ranges", "bytes")
      .header("Cache-Control", "private, max-age=3600");

    // Phones refuse to play or seek a film without byte ranges.
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
    if (range) {
      const size = object.data.length;
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) return reply.code(416).header("Content-Range", `bytes */${size}`).send();
      return reply.code(206).header("Content-Range", `bytes ${start}-${end}/${size}`).send(object.data.subarray(start, end + 1));
    }
    return reply.send(object.data);
  });

  // 4. Real-Time SSE Stream (supports ?token= for EventSource clients)
  app.get("/realtime/stream", async (request, reply) => {
    const { token } = request.query as { token?: string };
    let user;
    try {
      if (token) {
        user = app.jwt.verify<JwtUserPayload>(token);
      } else {
        await request.jwtVerify();
        user = request.user;
      }
      await assertLiveSession(user);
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
