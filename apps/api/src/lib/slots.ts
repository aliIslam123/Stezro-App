import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { fail } from "./errors.js";

type Db = Prisma.TransactionClient;

/** Takes one place in a slot. The guarded update makes two simultaneous requests safe. */
export async function reserveSlot(db: Db, slotId: string, owner: { partnerId: string; branchId: string }) {
  const slot = await db.bookingSlot.findUnique({ where: { id: slotId } });
  if (!slot || slot.partnerId !== owner.partnerId || slot.branchId !== owner.branchId) {
    fail(404, "SLOT_NOT_FOUND", "This time does not exist for the selected branch", "هذا الموعد غير موجود في الفرع المختار");
  }
  const taken = await db.bookingSlot.updateMany({
    where: { id: slotId, status: "AVAILABLE", reservedCount: { lt: slot!.capacity } },
    data: { reservedCount: { increment: 1 } },
  });
  if (taken.count === 0 || `${slot!.slotDate}T${slot!.startTime}` < cairoNow()) {
    fail(409, "SLOT_UNAVAILABLE", "This time was just taken. Choose another one.", "تم حجز هذا الموعد للتو. اختر موعدًا آخر.");
  }
  await db.bookingSlot.updateMany({
    where: { id: slotId, reservedCount: { gte: slot!.capacity } },
    data: { status: "FULL" },
  });
  return slot!;
}

export async function releaseSlot(db: Db, slotId: string | null) {
  if (!slotId) return;
  const released = await db.bookingSlot.updateMany({
    where: { id: slotId, reservedCount: { gt: 0 } },
    data: { reservedCount: { decrement: 1 } },
  });
  if (released.count > 0) {
    await db.bookingSlot.updateMany({ where: { id: slotId, status: "FULL" }, data: { status: "AVAILABLE" } });
  }
}

/** Slots are stored in local Egyptian time: "YYYY-MM-DDTHH:mm". */
export function cairoNow(): string {
  return new Date()
    .toLocaleString("sv-SE", { timeZone: "Africa/Cairo", hour12: false })
    .slice(0, 16)
    .replace(" ", "T");
}

export const cairoToday = () => cairoNow().slice(0, 10);

export const isoDate = /^\d{4}-\d{2}-\d{2}$/;
export const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

/** How far ahead customers can book. */
export const SLOT_HORIZON_DAYS = 28;

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Builds the bookable times for a branch from its weekly schedule. Existing slots are left alone. */
export async function generateSlots(branchId: string, startDate: string, days: number): Promise<number> {
  const [rules, blocked] = await Promise.all([
    prisma.partnerAvailabilityRule.findMany({ where: { branchId } }),
    prisma.partnerBlockedDate.findMany({ where: { branchId } }),
  ]);
  const byDay = new Map(rules.map((r) => [r.dayOfWeek, r]));
  const closed = new Set(blocked.map((b) => b.blockedDate));
  const data = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.parse(`${startDate}T00:00:00Z`) + i * 86_400_000);
    const slotDate = date.toISOString().slice(0, 10);
    const rule = byDay.get(date.getUTCDay());
    if (!rule?.isOpen || closed.has(slotDate)) continue;
    const breakStart = rule.breakStart ? toMinutes(rule.breakStart) : Infinity;
    const breakEnd = rule.breakEnd ? toMinutes(rule.breakEnd) : -Infinity;
    for (let m = toMinutes(rule.openTime); m + rule.slotDurationMinutes <= toMinutes(rule.closeTime); m += rule.slotDurationMinutes) {
      const end = m + rule.slotDurationMinutes;
      if (m < breakEnd && end > breakStart) continue;
      data.push({ partnerId: rule.partnerId, branchId, slotDate, startTime: toTime(m), endTime: toTime(end), capacity: rule.dailyCapacity });
    }
  }
  const { count } = await prisma.bookingSlot.createMany({ data, skipDuplicates: true });
  return count;
}

/** Keeps the calendar rolling, so a branch never runs out of dates because nobody re-saved its schedule. */
export async function ensureSlots(branchId: string): Promise<void> {
  const today = cairoToday();
  const edge = new Date(Date.parse(`${today}T00:00:00Z`) + (SLOT_HORIZON_DAYS - 7) * 86_400_000).toISOString().slice(0, 10);
  const covered = await prisma.bookingSlot.findFirst({ where: { branchId, slotDate: { gte: edge } }, select: { id: true } });
  if (!covered) await generateSlots(branchId, today, SLOT_HORIZON_DAYS);
}
