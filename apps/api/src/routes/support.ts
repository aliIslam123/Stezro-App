import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { notifyAdmins } from "../lib/audit.js";
import { getSettings } from "../lib/settings.js";
import { reference } from "../lib/reference.js";

const TITLES: Record<string, [string, string]> = {
  SUPPORT: ["Support message", "رسالة دعم"],
  CLOSURE: ["Account closure requested", "طلب إغلاق حساب"],
  DELETION: ["Account deletion requested", "طلب حذف حساب"],
};

export async function supportRoutes(app: FastifyInstance) {
  /** Contact details and published policies. Needed before sign-in, so it is public. */
  app.get("/support/info", async () => {
    const s = await getSettings();
    return {
      supportPhone: s.supportPhone, supportWhatsapp: s.supportWhatsapp, supportEmail: s.supportEmail,
      privacyPolicy: s.privacyPolicy, privacyPolicyAr: s.privacyPolicyAr, termsOfUse: s.termsOfUse, termsOfUseAr: s.termsOfUseAr,
    };
  });

  app.get("/support/requests", { preHandler: [authenticate] }, async (request) => ({
    items: await prisma.supportRequest.findMany({
      where: { userId: request.user.userId, type: { not: "RECOVERY" } },
      select: {
        id: true,
        reference: true,
        type: true,
        status: true,
        message: true,
        adminNote: true,
        createdAt: true,
        resolvedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  }));

  app.post("/support/requests", { preHandler: [requireRole("CUSTOMER", "PARTNER")] }, async (request, reply) => {
    const body = z
      .object({ type: z.enum(["SUPPORT", "CLOSURE", "DELETION"]), message: z.string().trim().max(2000).default("") })
      .refine((b) => b.type !== "SUPPORT" || b.message.length >= 5, { message: "Describe how we can help", path: ["message"] })
      .parse(request.body);
    const open =
      body.type === "SUPPORT"
        ? null
        : await prisma.supportRequest.findFirst({ where: { userId: request.user.userId, type: body.type, status: "OPEN" } });
    if (open) return { reference: open.reference };

    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.user.userId } });
    const created = await prisma.supportRequest.create({
      data: { reference: reference("SUP"), type: body.type, userId: user.id, username: user.username, message: body.message },
    });
    const [title, titleAr] = TITLES[body.type];
    await notifyAdmins({
      type: "SUPPORT_REQUEST",
      title,
      titleAr,
      body: `${user.name} · ${created.reference}`,
      bodyAr: `${user.name} · ${created.reference}`,
      deepLink: "/customers?tab=requests",
      referenceId: created.id,
    });
    return reply.code(201).send({ reference: created.reference });
  });
}
