import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { pushWaiting } from "./push.js";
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

/** 1 critical, 2 needs an action, 3 ordinary update, 4 information. */
export type Priority = 1 | 2 | 3 | 4;

export type NotificationInput = Pick<
  Prisma.NotificationUncheckedCreateInput,
  "userId" | "type" | "title" | "titleAr" | "body" | "bodyAr" | "deepLink" | "referenceId" | "vehicleId"
> & {
  /** A fixed id makes the message impossible to send twice. */
  id?: string;
  priority?: Priority;
  /** Stays on top of the inbox until the task behind it is done. Reading it is not doing it. */
  isAction?: boolean;
};

/** deepLink is an in-app path: the mobile router for customers, the portal for partners and admins. */
export async function createNotification(params: NotificationInput) {
  // A new task on the same item replaces the one that was waiting.
  if (params.referenceId && params.isAction) await resolveActions(params.referenceId, params.userId);
  const data = { ...params, priority: params.priority ?? (params.isAction ? 2 : 3) };
  if (data.id && (await prisma.notification.findUnique({ where: { id: data.id }, select: { id: true } }))) return null;
  let notif;
  try {
    notif = await prisma.notification.create({ data });
  } catch (e) {
    // Two runs of the same job: the first one sent it.
    if (data.id && (e as { code?: string }).code === "P2002") return null;
    throw e;
  }
  realtimeHub.publish({
    type: "notification.created",
    targetUserIds: [params.userId],
    payload: { notification: notif },
  });
  await pushWaiting(notif.id);
  return notif;
}

/** The task is done, so its message leaves the action list. Whether it was read does not change. */
export async function resolveActions(referenceId: string, userId?: string) {
  await prisma.notification.updateMany({
    where: { referenceId, isAction: true, resolvedAt: null, ...(userId ? { userId } : {}) },
    data: { resolvedAt: new Date() },
  });
}

export async function notifyAdmins(params: Omit<NotificationInput, "userId" | "id">) {
  const admins = await prisma.user.findMany({ where: { accountType: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  for (const admin of admins) await createNotification({ ...params, userId: admin.id });
}
