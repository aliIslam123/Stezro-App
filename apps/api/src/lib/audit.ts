import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { realtimeHub } from "./realtime.js";

export async function recordAuditLog(params: {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeData?: unknown;
  afterData?: unknown;
}) {
  return prisma.auditLog.create({
    data: {
      actorId: params.actorId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      beforeData: params.beforeData ? JSON.stringify(params.beforeData) : null,
      afterData: params.afterData ? JSON.stringify(params.afterData) : null,
    },
  });
}

export type NotificationInput = Pick<
  Prisma.NotificationUncheckedCreateInput,
  "userId" | "type" | "title" | "titleAr" | "body" | "bodyAr" | "deepLink" | "referenceId"
>;

/** deepLink is an in-app path: the mobile router for customers, the portal for partners and admins. */
export async function createNotification(params: NotificationInput) {
  const notif = await prisma.notification.create({ data: params });
  realtimeHub.publish({
    type: "notification.created",
    targetUserIds: [params.userId],
    payload: { notification: notif },
  });
  return notif;
}

export async function notifyAdmins(params: Omit<NotificationInput, "userId">) {
  const admins = await prisma.user.findMany({ where: { accountType: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  for (const admin of admins) await createNotification({ ...params, userId: admin.id });
}
