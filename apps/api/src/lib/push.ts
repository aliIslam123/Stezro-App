import crypto from "node:crypto";
import type { Notification, Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { DAY_MS, isQuiet } from "./clock.js";
import { getSettings } from "./settings.js";

type Account = { project_id: string; client_email: string; private_key: string };

/** The Firebase key file, whole, in one variable. Without it phones still ask every quarter of an hour. */
function account(): Account | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Account;
  } catch {
    console.error("[push] FIREBASE_SERVICE_ACCOUNT is not a valid key file");
    return null;
  }
}

let access: { token: string; until: number } | null = null;

async function accessToken(a: Account): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const url = "https://oauth2.googleapis.com/token";
  const claim = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: a.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: url,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(claim), a.private_key).toString("base64url");
  const res = await fetch(url, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${claim}.${signature}` }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Firebase sign-in failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  access = { token: body.access_token, until: Date.now() + (body.expires_in - 300) * 1000 };
  return access.token;
}

/** True when Firebase took the message. A phone that no longer has the app is forgotten. */
async function deliver(a: Account, device: { token: string; locale: string }, n: Notification): Promise<boolean> {
  const arabic = device.locale === "ar";
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(a)}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token: device.token,
        notification: { title: (arabic && n.titleAr) || n.title, body: (arabic && n.bodyAr) || n.body },
        // Firebase only carries text here. The open app builds its banner from it.
        data: {
          id: n.id,
          type: n.type,
          priority: String(n.priority),
          title: n.title,
          titleAr: n.titleAr ?? "",
          body: n.body,
          bodyAr: n.bodyAr ?? "",
          ...(n.deepLink ? { deepLink: n.deepLink } : {}),
        },
        android: { priority: "HIGH", ttl: "86400s", notification: { channel_id: "updates", icon: "ic_notification", color: "#EAC492" } },
      },
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (res.ok) return true;
  const error = await res.text();
  if (/UNREGISTERED|SENDER_ID_MISMATCH/.test(error)) await prisma.deviceToken.deleteMany({ where: { token: device.token } });
  else console.error(`[push] Firebase refused a message (${res.status}): ${error.slice(0, 300)}`);
  return false;
}

/** What may still ring a phone now. At night only what cannot wait: help on the road, an appointment soon, a time the owner chose. */
export async function alertable(now = new Date()): Promise<Prisma.NotificationWhereInput> {
  const settings = await getSettings();
  return {
    alertedAt: null,
    readAt: null,
    createdAt: { gt: new Date(now.getTime() - DAY_MS) },
    ...(isQuiet(settings.quietFrom, settings.quietTo, now)
      ? { OR: [{ priority: 1 }, { type: { in: ["ROADSIDE_UPDATED", "BOOKING_REMINDER", "PERSONAL_REMINDER"] } }] }
      : { priority: { lte: 3 } }),
  };
}

/** Each message rings once: whoever claims it first shows it. */
export async function claimAlert(id: string): Promise<boolean> {
  return (await prisma.notification.updateMany({ where: { id, alertedAt: null }, data: { alertedAt: new Date() } })).count === 1;
}

/**
 * Sends one new message, or with no id everything still waiting: held for the night, or refused earlier.
 * Never throws, because the message itself is already saved in the inbox.
 */
export async function pushWaiting(id?: string): Promise<number> {
  const a = account();
  if (!a) return 0;
  let sent = 0;
  try {
    const waiting = await prisma.notification.findMany({
      where: {
        ...(await alertable()),
        ...(id ? { id } : {}),
        user: { accountType: "CUSTOMER", status: "ACTIVE", pushEnabled: true, deviceTokens: { some: {} } },
      },
      include: { user: { select: { tokenVersion: true, deviceTokens: true } } },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    for (const { user, ...n } of waiting) {
      // A phone whose session was ended gets nothing until its owner signs in again.
      const devices = user.deviceTokens.filter((d) => d.sessionVersion === user.tokenVersion);
      if (devices.length === 0 || !(await claimAlert(n.id))) continue;
      const results = await Promise.allSettled(devices.map((d) => deliver(a, d, n)));
      for (const r of results) if (r.status === "rejected") console.error("[push]", r.reason);
      if (results.some((r) => r.status === "fulfilled" && r.value)) sent++;
      else await prisma.notification.update({ where: { id: n.id }, data: { alertedAt: null } });
    }
  } catch (e) {
    console.error("[push]", e);
  }
  return sent;
}
