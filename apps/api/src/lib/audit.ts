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

export async function createNotification(params: {
  userId: string;
  type: string;
  title: string;
  titleAr?: string;
  body: string;
  bodyAr?: string;
  deepLink?: string;
  referenceId?: string;
}) {
  const notif = await prisma.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      titleAr: params.titleAr,
      body: params.body,
      bodyAr: params.bodyAr,
      deepLink: params.deepLink,
      referenceId: params.referenceId,
    },
  });

  realtimeHub.publish({
    type: "notification.created",
    targetUserIds: [params.userId],
    payload: { notification: notif },
  });

  return notif;
}
