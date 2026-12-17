import type { CoverageItem, MaintenanceEvent, Prisma, Vehicle } from "@prisma/client";
import { prisma } from "./prisma.js";
import { createNotification } from "./audit.js";
import { fail } from "./errors.js";

type Db = Prisma.TransactionClient;
export const DAY = 86_400_000;

const COVERAGE_NOTICE_DAYS = 45;
const COVERAGE_NOTICE_KM = 2_000;
const CHECKIN_AFTER_DAYS = 45;
const STALE_MILEAGE_DAYS = 90;
/** Nobody drives this much between two updates; a typo does. */
const MAX_KM_PER_DAY = 700;
const ALWAYS_PLAUSIBLE_KM = 3_000;

export async function ownedVehicle(customerId: string | undefined, vehicleId: string): Promise<Vehicle> {
  const ownership = customerId
    ? await prisma.vehicleOwnership.findFirst({
        where: { customerId, vehicleId, ownershipStatus: "ACTIVE" },
        include: { vehicle: true },
      })
    : null;
  if (!ownership) {
    fail(403, "VEHICLE_ACCESS_DENIED", "This vehicle is not linked to your account", "هذه السيارة غير مرتبطة بحسابك");
  }
  return ownership!.vehicle;
}

export function daysUntil(date: Date | null | undefined, now = new Date()): number | null {
  return date ? Math.ceil((date.getTime() - now.getTime()) / DAY) : null;
}

// ---------- Coverage ----------

export type CoverageState = "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "UNKNOWN" | "NEEDS_UPDATE";

export function coverageState(item: CoverageItem, mileage: number): CoverageState {
  if (item.needsUpdate) return "NEEDS_UPDATE";
  if (!item.expiryDate && !item.expiryMileage) return "UNKNOWN";
  const days = daysUntil(item.expiryDate);
  const km = item.expiryMileage ? item.expiryMileage - mileage : null;
  if ((days !== null && days <= 0) || (km !== null && km <= 0)) return "EXPIRED";
  if ((days !== null && days <= COVERAGE_NOTICE_DAYS) || (km !== null && km <= COVERAGE_NOTICE_KM)) return "EXPIRING_SOON";
  return "ACTIVE";
}

// ---------- Pulse ----------

export function eventTiming(event: MaintenanceEvent, mileage: number) {
  const kmRemaining = event.dueMileage === null ? null : event.dueMileage - mileage;
  const daysRemaining = daysUntil(event.dueDate);
  const needsAction = (kmRemaining !== null && kmRemaining <= 300) || (daysRemaining !== null && daysRemaining <= 7);
  return { kmRemaining, daysRemaining, needsAction };
}

/** Lower is more urgent. Days and kilometres are compared on one scale (about 50 km a day). */
function urgency(event: MaintenanceEvent, mileage: number): number {
  const { kmRemaining, daysRemaining } = eventTiming(event, mileage);
  const byKm = kmRemaining === null ? Infinity : kmRemaining / 50;
  const score = Math.min(byKm, daysRemaining ?? Infinity);
  return (event.status === "ACTION_REQUIRED" ? -1_000_000 : 0) + (Number.isFinite(score) ? score : 100_000);
}

export function describeEvent(event: MaintenanceEvent, mileage: number) {
  return { ...event, ...eventTiming(event, mileage) };
}

export function openEventsByUrgency(events: MaintenanceEvent[], mileage: number) {
  return events
    .filter((e) => e.status === "UPCOMING" || e.status === "ACTION_REQUIRED")
    .sort((a, b) => urgency(a, mileage) - urgency(b, mileage));
}

/**
 * Brings Pulse in line with what is recorded: due service, expiring coverage and stale mileage.
 * Generated events use fixed ids, so running this twice never creates a duplicate.
 */
export async function syncPulse(vehicleId: string): Promise<void> {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    include: {
      coverageItems: { where: { archivedAt: null } },
      maintenanceEvents: { where: { status: { in: ["UPCOMING", "ACTION_REQUIRED"] } } },
      ownerships: {
        where: { ownershipStatus: "ACTIVE" },
        include: { customer: { include: { user: { select: { id: true, notificationPrefs: true } } } } },
      },
    },
  });
  if (!vehicle) return;

  const wanted = new Map<string, Prisma.MaintenanceEventUncheckedCreateInput>();

  for (const item of vehicle.coverageItems) {
    const state = coverageState(item, vehicle.mileage);
    const days = daysUntil(item.expiryDate);
    const renewable = item.type === "INSURANCE" || item.type === "VEHICLE_LICENSE";
    // An old expired battery warranty is history, not something to keep asking about.
    const relevant = state === "EXPIRING_SOON" || (state === "EXPIRED" && (renewable || (days !== null && days > -30)));
    if (!relevant) continue;
    const id = `cov_${item.id}_${item.expiryDate?.toISOString().slice(0, 10) ?? item.expiryMileage}`;
    const expired = state === "EXPIRED";
    wanted.set(id, {
      id,
      vehicleId,
      category: "COVERAGE",
      systemType: "WARRANTY",
      title: expired ? `${item.title} expired` : `${item.title} expiring`,
      titleAr: expired ? `انتهت صلاحية ${item.titleAr ?? item.title}` : `${item.titleAr ?? item.title} على وشك الانتهاء`,
      description: "Based on the date recorded in your Warranty Wallet.",
      descriptionAr: "بناءً على التاريخ المسجل في محفظة الضمان.",
      dueDate: item.expiryDate,
      dueMileage: item.expiryMileage,
    });
  }

  const mileageAge = vehicle.mileageUpdatedAt ? -(daysUntil(vehicle.mileageUpdatedAt) ?? 0) : null;
  if (vehicle.mileageUpdatedAt && mileageAge !== null && mileageAge >= CHECKIN_AFTER_DAYS) {
    const id = `chk_${vehicleId}_${vehicle.mileageUpdatedAt.toISOString().slice(0, 10)}`;
    wanted.set(id, {
      id,
      vehicleId,
      category: "OWNERSHIP",
      systemType: "CHECKIN",
      title: "Mileage update",
      titleAr: "تحديث قراءة العداد",
      description: "Your reminders are only as accurate as your last recorded mileage.",
      descriptionAr: "دقة التذكيرات تعتمد على آخر قراءة مسجلة للعداد.",
      dueDate: new Date(vehicle.mileageUpdatedAt.getTime() + STALE_MILEAGE_DAYS * DAY),
    });
  }

  for (const event of vehicle.maintenanceEvents) {
    const generated = event.id.startsWith("cov_") || event.id.startsWith("chk_");
    if (generated && !wanted.has(event.id)) {
      await prisma.maintenanceEvent.update({
        where: { id: event.id },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
    }
  }
  for (const [id, data] of wanted) {
    await prisma.maintenanceEvent.upsert({ where: { id }, create: data, update: { title: data.title, titleAr: data.titleAr } });
  }

  const open = await prisma.maintenanceEvent.findMany({
    where: { vehicleId, status: { in: ["UPCOMING", "ACTION_REQUIRED"] } },
  });
  for (const event of open) {
    const needsAction = eventTiming(event, vehicle.mileage).needsAction;
    const status = needsAction ? "ACTION_REQUIRED" : "UPCOMING";
    if (event.status === status) continue;
    // Admin may flag an undated item by hand; only dated items move by themselves.
    if (event.dueDate === null && event.dueMileage === null) continue;
    const changed = await prisma.maintenanceEvent.updateMany({
      where: { id: event.id, status: event.status },
      data: { status },
    });
    if (!needsAction || changed.count === 0) continue;
    for (const ownership of vehicle.ownerships) {
      const user = ownership.customer.user;
      if (!wantsNotification(user.notificationPrefs, event)) continue;
      await createNotification({
        userId: user.id,
        type: "PULSE_ATTENTION",
        title: event.title,
        titleAr: event.titleAr ?? undefined,
        body: `${vehicle.make} ${vehicle.model} needs your attention.`,
        bodyAr: `سيارتك ${vehicle.make} ${vehicle.model} تحتاج انتباهك.`,
        deepLink: `/pulse/event/${event.id}`,
        referenceId: event.id,
      });
    }
  }
}

function wantsNotification(raw: string, event: MaintenanceEvent): boolean {
  let prefs: Record<string, boolean> = {};
  try {
    prefs = JSON.parse(raw);
  } catch {
    return true;
  }
  const key =
    event.category === "COVERAGE" ? "coverage" : event.systemType === "CHECKIN" ? "mileage" : event.category === "CARE" ? "maintenance" : "pulse";
  return prefs[key] !== false;
}

// ---------- Garage status ----------

export type GarageStatus = { code: "IN_ORDER" | "ATTENTION" | "INFO_REQUIRED"; count: number };

export function garageStatus(
  vehicle: Vehicle & { coverageItems: CoverageItem[] },
  events: MaintenanceEvent[],
  hasMileageConflict: boolean
): GarageStatus {
  const attention = events.filter((e) => e.status === "ACTION_REQUIRED").length;
  if (attention > 0) return { code: "ATTENTION", count: attention };
  const stale =
    vehicle.mileageUpdatedAt !== null && Date.now() - vehicle.mileageUpdatedAt.getTime() > STALE_MILEAGE_DAYS * DAY;
  const gaps = vehicle.coverageItems.filter((c) => c.needsUpdate).length + (stale ? 1 : 0) + (hasMileageConflict ? 1 : 0);
  return gaps > 0 ? { code: "INFO_REQUIRED", count: gaps } : { code: "IN_ORDER", count: 0 };
}

// ---------- Mileage ----------

export type MileageSource = "OWNER" | "PARTNER" | "STERZO" | "INSPECTION";

/**
 * Records a reading. A lower or implausible value is kept for review and never
 * replaces the accepted one.
 */
export async function recordMileage(
  db: Db,
  input: { vehicleId: string; value: number; source: MileageSource; userId: string; idempotencyKey?: string }
) {
  if (input.idempotencyKey) {
    const existing = await db.mileageReading.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing && existing.vehicleId === input.vehicleId) return existing;
  }
  const vehicle = await db.vehicle.findUniqueOrThrow({ where: { id: input.vehicleId } });
  const days = vehicle.mileageUpdatedAt ? Math.max(1, (Date.now() - vehicle.mileageUpdatedAt.getTime()) / DAY) : Infinity;
  const delta = input.value - vehicle.mileage;

  let reason: string | null = null;
  if (delta < 0) reason = `Lower than the recorded ${vehicle.mileage} km`;
  else if (delta > ALWAYS_PLAUSIBLE_KM && delta / days > MAX_KM_PER_DAY) reason = `Unusual increase of ${delta} km`;

  const reading = await db.mileageReading.create({
    data: {
      vehicleId: input.vehicleId,
      value: input.value,
      source: input.source,
      status: reason ? "CONFLICT" : "ACCEPTED",
      reason,
      submittedById: input.userId,
      idempotencyKey: input.idempotencyKey,
    },
  });
  if (!reason) {
    await db.vehicle.update({
      where: { id: input.vehicleId },
      data: { mileage: input.value, mileageSource: input.source, mileageUpdatedAt: new Date() },
    });
  }
  return reading;
}
