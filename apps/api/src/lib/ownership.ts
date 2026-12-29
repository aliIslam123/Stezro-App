import type { CoverageItem, LogbookRecord, MaintenanceEvent, MaintenanceRule, Prisma, Vehicle } from "@prisma/client";
import { prisma } from "./prisma.js";
import { createNotification, resolveActions } from "./audit.js";
import { fail } from "./errors.js";
import { getSettings } from "./settings.js";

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
  const needsAction = (kmRemaining !== null && kmRemaining <= (event.noticeKm ?? 300)) || (daysRemaining !== null && daysRemaining <= (event.noticeDays ?? 7));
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

// ---------- Maintenance rules ----------

/** The closest rule for each service: one written for the model wins over one for the whole make. */
export function rulesFor(rules: MaintenanceRule[], v: Pick<Vehicle, "make" | "model" | "year">): MaintenanceRule[] {
  const fits = rules.filter(
    (r) =>
      r.status === "APPROVED" &&
      (r.intervalKm !== null || r.intervalMonths !== null) &&
      r.make.toLowerCase() === v.make.toLowerCase() &&
      (!r.model || v.model.toLowerCase().includes(r.model.toLowerCase())) &&
      (r.yearFrom === null || v.year >= r.yearFrom) &&
      (r.yearTo === null || v.year <= r.yearTo)
  );
  const best = new Map<string, MaintenanceRule>();
  for (const r of fits) {
    const now = best.get(r.serviceKey);
    if (!now || Number(Boolean(r.model)) > Number(Boolean(now.model)) || (Boolean(r.model) === Boolean(now.model) && r.version > now.version)) {
      best.set(r.serviceKey, r);
    }
  }
  return [...best.values()];
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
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
      logbookRecords: { where: { serviceKey: { not: null } }, orderBy: [{ recordDate: "desc" }, { createdAt: "desc" }] },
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

  const rules = rulesFor(await prisma.maintenanceRule.findMany({ where: { status: "APPROVED" } }), vehicle);
  let missingHistory = false;
  for (const rule of rules) {
    const matching = vehicle.logbookRecords.filter((r) => r.serviceKey === rule.serviceKey);
    const base: LogbookRecord | undefined = matching.find((r) => r.verificationStatus === "VERIFIED");
    if (!base) {
      // No verified service means no due date. Ask for the record instead of guessing one.
      if (!matching.some((r) => ["SUBMITTED", "UNDER_REVIEW"].includes(r.verificationStatus))) missingHistory = true;
      continue;
    }
    // A workshop that serviced this car and stated the next visit knows more than a general rule.
    const stated = vehicle.maintenanceEvents.some((e) => e.source === "PARTNER" && e.serviceKey === rule.serviceKey && e.createdAt >= base.recordDate);
    if (stated) continue;
    const id = `rule_${rule.id}_${vehicleId}_${base.id}`;
    wanted.set(id, {
      id,
      vehicleId,
      category: "CARE",
      systemType: "MILEAGE",
      title: rule.title,
      titleAr: rule.titleAr,
      reason: `Counted from your last verified service. Schedule: ${rule.source}`,
      reasonAr: `محسوب من آخر صيانة موثقة. مصدر الموعد: ${rule.source}`,
      ruleId: rule.id,
      ruleVersion: rule.version,
      serviceKey: rule.serviceKey,
      serviceCategory: "SERVICE_BAY",
      noticeKm: rule.noticeKm,
      noticeDays: rule.noticeDays,
      intervalStartMileage: rule.intervalKm ? base.mileage : null,
      dueMileage: rule.intervalKm ? base.mileage + rule.intervalKm : null,
      dueDate: rule.intervalMonths ? addMonths(base.recordDate, rule.intervalMonths) : null,
    });
  }
  if (missingHistory) {
    const id = `info_${vehicleId}`;
    wanted.set(id, {
      id,
      vehicleId,
      category: "OWNERSHIP",
      systemType: "HISTORY",
      title: "Add your last service",
      titleAr: "أضف آخر صيانة",
      description: "Your next service date appears once your last one is recorded and verified.",
      descriptionAr: "يظهر موعد الصيانة القادمة بعد تسجيل آخر صيانة واعتمادها.",
    });
  }

  for (const event of vehicle.maintenanceEvents) {
    const generated = /^(cov|chk|rule|info)_/.test(event.id);
    if (generated && !wanted.has(event.id)) {
      // A newer service closes the old date. A retired rule or a rejected record only withdraws it.
      const base = vehicle.logbookRecords.find((r) => event.id.endsWith(`_${r.id}`));
      const done = !event.ruleId || (rules.some((r) => r.id === event.ruleId) && base?.verificationStatus === "VERIFIED");
      await prisma.maintenanceEvent.update({
        where: { id: event.id },
        data: done ? { status: "COMPLETED", completedAt: new Date() } : { status: "WITHDRAWN" },
      });
      await resolveActions(event.id);
    }
  }
  for (const [id, data] of wanted) {
    const { id: _id, vehicleId: _vehicle, ...facts } = data;
    await prisma.maintenanceEvent.upsert({ where: { id }, create: data, update: facts });
    // The same question can come back, for example after a record was rejected.
    const closed = id.startsWith("info_") ? ["COMPLETED", "WITHDRAWN"] : ["WITHDRAWN"];
    await prisma.maintenanceEvent.updateMany({ where: { id, status: { in: closed } }, data: { status: "UPCOMING", completedAt: null } });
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
        id: `pulse_${event.id}_${user.id}`,
        userId: user.id,
        vehicleId,
        type: "PULSE_ATTENTION",
        isAction: true,
        title: event.title,
        titleAr: event.titleAr ?? undefined,
        body: `${vehicle.make} ${vehicle.model} needs your attention.`,
        bodyAr: `سيارتك ${vehicle.make} ${vehicle.model} تحتاج انتباهك.`,
        deepLink: `/pulse/event/${event.id}`,
        referenceId: event.id,
      });
    }
  }

  if (vehicle.signatureHandoverAt) {
    const { firstChapterDays } = await getSettings();
    const left = daysUntil(new Date(vehicle.signatureHandoverAt.getTime() + firstChapterDays * DAY)) ?? 0;
    for (const { id, customer } of left > 0 && left <= 7 ? vehicle.ownerships : []) {
      await createNotification({
        id: `chapter_${id}`,
        userId: customer.user.id,
        vehicleId,
        type: "FIRST_CHAPTER",
        title: "Your First Chapter ends this week",
        titleAr: "فصلك الأول ينتهي هذا الأسبوع",
        body: "Your Garage, Logbook and services stay yours after it.",
        bodyAr: "الجراج والسجل والخدمات مستمرة معك بعده.",
        deepLink: "/garage",
        referenceId: vehicleId,
      });
    }
  }
  await prisma.vehicle.update({ where: { id: vehicleId }, data: { pulseSyncedAt: new Date() } });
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
  const history = events.some((e) => e.systemType === "HISTORY" && e.status === "UPCOMING");
  const gaps = (history ? 1 : 0) + vehicle.coverageItems.filter((c) => c.needsUpdate).length + (stale ? 1 : 0) + (hasMileageConflict ? 1 : 0);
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
