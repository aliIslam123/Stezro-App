import type { Prisma, ScheduledNotification } from "@prisma/client";
import { prisma } from "./prisma.js";
import { createNotification, type Priority } from "./audit.js";
import { CAIRO, MINUTE, localStamp, occurrenceDate, toUtc } from "./clock.js";
import { DAY, syncPulse } from "./ownership.js";
import { getSettings } from "./settings.js";

const MAX_ATTEMPTS = 5;
const PULSE_EVERY_MS = 12 * 60 * MINUTE;

// ---------- The queue ----------

type Wanted = { dedupeKey: string; sendAt: Date; payload: Record<string, unknown> };

/** Makes the waiting jobs of one item equal to the wanted list. Whatever is no longer true is cancelled. */
async function setJobs(source: string, sourceId: string, owner: { userId: string; vehicleId: string }, wanted: Wanted[]) {
  await prisma.scheduledNotification.updateMany({
    where: { source, sourceId, status: "QUEUED", dedupeKey: { notIn: wanted.map((w) => w.dedupeKey) } },
    data: { status: "CANCELLED" },
  });
  for (const w of wanted) {
    const data = { sendAt: w.sendAt, payload: JSON.stringify(w.payload) };
    await prisma.scheduledNotification.upsert({
      where: { dedupeKey: w.dedupeKey },
      create: { ...data, ...owner, source, sourceId, dedupeKey: w.dedupeKey },
      update: {},
    });
    // The appointment moved away and came back. One that was already sent stays sent.
    await prisma.scheduledNotification.updateMany({ where: { dedupeKey: w.dedupeKey, status: "CANCELLED" }, data: { ...data, status: "QUEUED" } });
  }
}

// ---------- Appointments ----------

export function bookingStart(b: { preferredDate: string; preferredTime: string }): Date | null {
  return b.preferredDate && b.preferredTime ? toUtc(b.preferredDate, b.preferredTime) : null;
}

/** Call after any change to a booking. Only a confirmed appointment has reminders, and only future ones. */
export async function syncBookingReminders(bookingId: string, now = new Date()) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { customer: true } });
  if (!b) return;
  const start = b.status === "CONFIRMED" ? bookingStart(b) : null;
  const { bookingReminderHours } = await getSettings();
  const wanted = start
    ? bookingReminderHours
        .map((hours) => ({
          dedupeKey: `booking_${b.id}_${start.toISOString()}_${hours}h`,
          sendAt: new Date(start.getTime() - hours * 60 * MINUTE),
          payload: { start: start.toISOString(), hours },
        }))
        .filter((w) => w.sendAt >= now)
    : [];
  await setJobs("BOOKING", b.id, { userId: b.customer.userId, vehicleId: b.vehicleId }, wanted);
}

async function sendBooking(job: ScheduledNotification, now: Date): Promise<string | null> {
  const { start, hours } = JSON.parse(job.payload) as { start: string; hours: number };
  const b = await prisma.booking.findUnique({ where: { id: job.sourceId }, include: { partner: true, service: true, customer: true } });
  if (!b || b.status !== "CONFIRMED" || bookingStart(b)?.toISOString() !== start) return "The appointment changed";
  if (!(await owns(b.customerId, b.vehicleId))) return "The vehicle has a new owner";
  const left = Date.parse(start) - now.getTime();
  // A "tomorrow" message that wakes up two hours before the appointment would be wrong.
  if (left < (hours * 60 * MINUTE) / 2) return "Too late to be useful";
  const time = b.preferredTime;
  const sameDay = localStamp(now).slice(0, 10) === b.preferredDate;
  await createNotification({
    id: job.dedupeKey,
    userId: b.customer.userId,
    vehicleId: b.vehicleId,
    type: "BOOKING_REMINDER",
    priority: 2,
    title: sameDay ? `Your appointment is today at ${time}` : `Your appointment is on ${b.preferredDate} at ${time}`,
    titleAr: sameDay ? `موعدك اليوم الساعة ${time}` : `موعدك يوم ${b.preferredDate} الساعة ${time}`,
    body: `${b.service.name} at ${b.partner.businessName}.${b.preparation ? ` ${b.preparation}` : ""}`,
    bodyAr: `${b.service.nameAr ?? b.service.name} لدى ${b.partner.businessNameAr ?? b.partner.businessName}.${b.preparation ? ` ${b.preparation}` : ""}`,
    deepLink: `/bookings/${b.id}`,
    referenceId: b.id,
  });
  return null;
}

async function owns(customerId: string, vehicleId: string) {
  return (await prisma.vehicleOwnership.count({ where: { customerId, vehicleId, ownershipStatus: "ACTIVE" } })) > 0;
}

// ---------- Personal reminders ----------

type Repeating = { localDate: string; localTime: string; timezone: string; recurrence: string };

export const occurrenceAt = (r: Repeating, n: number) => toUtc(occurrenceDate(r.localDate, r.recurrence, n), r.localTime, r.timezone);

/** The next occurrence that is still ahead, at least one step on. */
export function nextOccurrence(r: Repeating & { occurrence: number }, now = new Date()): number {
  let n = r.occurrence + 1;
  while (occurrenceAt(r, n) <= now) n++;
  return n;
}

export async function syncReminder(id: string, now = new Date()) {
  const r = await prisma.personalReminder.findUnique({ where: { id }, include: { customer: true } });
  if (!r) return;
  const wanted: Wanted[] = [];
  if (r.status === "ACTIVE") {
    if (r.snoozedUntil && r.snoozedUntil >= now) {
      const at = r.snoozedUntil;
      wanted.push({ dedupeKey: `reminder_${id}_r${r.revision}_z${at.toISOString()}`, sendAt: at, payload: { occurrence: r.occurrence, snoozed: true } });
    }
    // A lead time that already passed is skipped. A repeating reminder goes on to its next turn.
    for (let n = r.occurrence; n < r.occurrence + 800; n++) {
      const due = occurrenceAt(r, n);
      const sendAt = new Date(due.getTime() - r.leadMinutes * MINUTE);
      const dedupeKey = `reminder_${id}_r${r.revision}_${due.toISOString()}`;
      if (sendAt >= now) {
        const sent = await prisma.scheduledNotification.count({ where: { dedupeKey, status: "SENT" } });
        if (!sent) {
          wanted.push({ dedupeKey, sendAt, payload: { occurrence: n } });
          break;
        }
      }
      if (r.recurrence === "NONE") break;
    }
  }
  await setJobs("REMINDER", id, { userId: r.customer.userId, vehicleId: r.vehicleId }, wanted);
}

async function sendReminder(job: ScheduledNotification, now: Date): Promise<string | null> {
  const { occurrence } = JSON.parse(job.payload) as { occurrence: number };
  const r = await prisma.personalReminder.findUnique({ where: { id: job.sourceId } });
  if (!r || r.status !== "ACTIVE") return "The reminder ended";
  const owned = await prisma.vehicleOwnership.count({ where: { id: r.ownershipId, ownershipStatus: "ACTIVE" } });
  if (!owned) {
    await prisma.personalReminder.update({ where: { id: r.id }, data: { status: "STOPPED" } });
    return "The vehicle has a new owner";
  }
  const due = occurrenceAt(r, occurrence);
  const [date, time] = localStamp(due, r.timezone).split("T");
  await createNotification({
    id: job.dedupeKey,
    userId: job.userId!,
    vehicleId: r.vehicleId,
    type: "PERSONAL_REMINDER",
    priority: 3,
    title: r.title,
    titleAr: r.title,
    body: `Your reminder · ${date} ${time}${r.notes ? ` · ${r.notes}` : ""}`,
    bodyAr: `تذكيرك · ${date} ${time}${r.notes ? ` · ${r.notes}` : ""}`,
    deepLink: `/pulse/reminder/${r.id}`,
    referenceId: r.id,
  });
  await prisma.personalReminder.update({ where: { id: r.id }, data: { occurrence, dueAt: due, snoozedUntil: null } });
  // Queue the next turn from just after this one.
  await syncReminder(r.id, new Date(Math.max(now.getTime(), job.sendAt.getTime()) + 1));
  return null;
}

// ---------- Messages from Sterzo ----------

export type MessagePayload = {
  audience: "ONE" | "CUSTOMERS" | "PARTNERS";
  userId?: string;
  make?: string;
  priority: Priority;
  title: string;
  titleAr?: string;
  body: string;
  bodyAr?: string;
  deepLink?: string;
};

/** Who gets it is decided when it is sent, so a suspended account or a sold car drops out by itself. */
export async function messageAudience(m: Pick<MessagePayload, "audience" | "userId" | "make">) {
  const where: Prisma.UserWhereInput =
    m.audience === "ONE"
      ? { id: m.userId ?? "", status: "ACTIVE", accountType: { not: "ADMIN" } }
      : m.audience === "PARTNERS"
        ? { accountType: "PARTNER", status: "ACTIVE" }
        : {
            accountType: "CUSTOMER",
            status: "ACTIVE",
            ...(m.make
              ? { customer: { ownerships: { some: { ownershipStatus: "ACTIVE", vehicle: { make: { equals: m.make, mode: "insensitive" } } } } } }
              : {}),
          };
  return prisma.user.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

async function sendMessage(job: ScheduledNotification): Promise<string | null> {
  const { audience, userId, make, ...content } = JSON.parse(job.payload) as MessagePayload;
  const users = await messageAudience({ audience, userId, make });
  if (users.length === 0) return "Nobody matches this audience any more";
  for (const u of users) await createNotification({ ...content, id: `msg_${job.id}_${u.id}`, userId: u.id, type: "STERZO_MESSAGE" });
  await prisma.scheduledNotification.update({ where: { id: job.id }, data: { recipients: users.length } });
  return null;
}

// ---------- The clock ----------

const SEND: Record<string, (job: ScheduledNotification, now: Date) => Promise<string | null>> = {
  BOOKING: sendBooking,
  REMINDER: sendReminder,
  MESSAGE: sendMessage,
};

/** Sends one job. Every message has a fixed id, so a job that failed halfway can safely run again. */
export async function dispatch(job: ScheduledNotification, now = new Date()): Promise<string> {
  const claimed = await prisma.scheduledNotification.updateMany({
    where: { id: job.id, status: "QUEUED", attempts: job.attempts },
    data: { attempts: { increment: 1 }, sendAt: new Date(now.getTime() + 2 ** job.attempts * MINUTE) },
  });
  if (claimed.count === 0) return "TAKEN";
  try {
    const skipped = await SEND[job.source](job, now);
    const status = skipped ? "SKIPPED" : "SENT";
    await prisma.scheduledNotification.update({
      where: { id: job.id },
      data: { status, lastError: skipped, sendAt: job.sendAt, sentAt: skipped ? null : now, ...(status === "SENT" && job.userId ? { recipients: 1 } : {}) },
    });
    return status;
  } catch (e) {
    const failed = job.attempts + 1 >= MAX_ATTEMPTS;
    await prisma.scheduledNotification.update({
      where: { id: job.id },
      data: { lastError: String((e as Error).message).slice(0, 300), ...(failed ? { status: "FAILED" } : {}) },
    });
    return failed ? "FAILED" : "RETRY";
  }
}

/** Runs every minute on the server: sends what is due and refreshes Pulse, whether or not anybody opens the app. */
export async function tick(now = new Date()) {
  const due = await prisma.scheduledNotification.findMany({
    where: { status: "QUEUED", sendAt: { lte: now } },
    orderBy: { sendAt: "asc" },
    take: 100,
  });
  const result: Record<string, number> = {};
  for (const job of due) {
    const status = await dispatch(job, now);
    result[status] = (result[status] ?? 0) + 1;
  }

  const vehicles = await prisma.vehicle.findMany({
    where: {
      ownerships: { some: { ownershipStatus: "ACTIVE" } },
      OR: [{ pulseSyncedAt: null }, { pulseSyncedAt: { lt: new Date(Date.now() - PULSE_EVERY_MS) } }],
    },
    select: { id: true },
    take: 20,
  });
  let pulseError: string | null = null;
  for (const v of vehicles) {
    try {
      await syncPulse(v.id);
    } catch (e) {
      pulseError = String((e as Error).message).slice(0, 300);
    }
  }
  const run = { at: now.toISOString(), sent: result.SENT ?? 0, problems: (result.FAILED ?? 0) + (result.RETRY ?? 0), vehicles: vehicles.length, error: pulseError };
  const value = JSON.stringify(run);
  await prisma.appSetting.upsert({ where: { key: "scheduler.last" }, update: { value }, create: { key: "scheduler.last", value } });
  return run;
}

export async function lastRun(): Promise<{ at: string; error: string | null } | null> {
  const row = await prisma.appSetting.findUnique({ where: { key: "scheduler.last" } });
  return row ? JSON.parse(row.value) : null;
}

/** Ordinary phone alerts wait for the morning; urgent ones and times the owner chose do not. */
export function isQuiet(from: string, to: string, now = new Date()): boolean {
  const time = localStamp(now, CAIRO).slice(11);
  if (from === to) return false;
  return from < to ? time >= from && time < to : time >= from || time < to;
}

export { DAY };
