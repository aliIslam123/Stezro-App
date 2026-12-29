import { z } from "zod";
import type { Prisma, ServiceCatalog, Vehicle } from "@prisma/client";
import { recordMileage } from "./ownership.js";
import { sha256 } from "./auth.js";

type Db = Prisma.TransactionClient;

/** What a partner fills in when a job is done. Only the total is always needed. */
export const completionSchema = z.object({
  finalAmountEgp: z.number().min(0).max(5_000_000),
  summary: z.string().trim().max(1000).optional(),
  mileage: z.number().int().min(0).max(2_000_000).optional(),
  invoiceNumber: z.string().trim().min(1).max(60).optional(),
  invoicePath: z.string().optional(),
  warranty: z
    .object({
      type: z.enum(["BATTERY", "CERAMIC", "PPF", "TYRES", "OTHER"]),
      title: z.string().trim().min(2).max(80),
      months: z.number().int().min(1).max(180),
    })
    .optional(),
  nextServiceKm: z.number().int().min(1000).max(100_000).optional(),
  nextServiceMonths: z.number().int().min(1).max(60).optional(),
});
export type CompletionInput = z.infer<typeof completionSchema>;

/**
 * One completion updates every place it matters: Logbook, invoice, Warranty Wallet, Pulse.
 * The caller has already moved the job to COMPLETED with a guarded update, so this runs once.
 */
export async function applyCompletion(
  db: Db,
  job: {
    key: string; // booking:<id> or roadside:<id>
    bookingId?: string;
    vehicle: Vehicle;
    customerId: string;
    partner: { id: string; businessName: string };
    service: Pick<ServiceCatalog, "name" | "nameAr" | "category" | "createsRecord" | "routeKey">;
    maintenanceEventId?: string | null;
    actorId: string;
  },
  input: CompletionInput
) {
  const now = new Date();
  const { vehicle } = job;

  if (input.mileage !== undefined) {
    await recordMileage(db, {
      vehicleId: vehicle.id,
      value: input.mileage,
      source: "PARTNER",
      userId: job.actorId,
      idempotencyKey: `${job.key}:mileage`,
    });
  }

  if (job.service.createsRecord) {
    await db.logbookRecord.create({
      data: {
        id: `rec_${job.key}`,
        vehicleId: vehicle.id,
        customerId: job.customerId,
        recordType: job.service.name,
        serviceKey: job.service.routeKey,
        recordDate: now,
        mileage: input.mileage ?? vehicle.mileage,
        providerName: job.partner.businessName,
        notes: input.summary,
        documentPath: input.invoicePath,
        sourceType: "PARTNER",
        amountEgp: input.finalAmountEgp,
        verificationStatus: "SUBMITTED",
      },
    });
  }

  if (input.finalAmountEgp > 0) {
    await db.invoice.create({
      data: {
        customerId: job.customerId,
        vehicleId: vehicle.id,
        partnerId: job.partner.id,
        bookingId: job.bookingId,
        uploadedByUserId: job.actorId,
        uploadedByRole: "PARTNER",
        providerName: job.partner.businessName,
        invoiceNumber: input.invoiceNumber ?? `AUTO-${job.key.slice(-8).toUpperCase()}`,
        invoiceDate: now,
        amountEgp: input.finalAmountEgp,
        serviceCategory: job.service.category,
        filePath: input.invoicePath ?? "",
        fileHash: sha256(input.invoicePath ?? job.key),
      },
    });
  }

  if (input.warranty) {
    const expiry = new Date(now);
    expiry.setMonth(expiry.getMonth() + input.warranty.months);
    await db.coverageItem.create({
      data: {
        vehicleId: vehicle.id,
        type: input.warranty.type,
        title: input.warranty.title,
        provider: job.partner.businessName,
        startDate: now,
        expiryDate: expiry,
        documentPath: input.invoicePath,
        sourceKey: `${job.key}:warranty`,
      },
    });
  }

  const event = job.maintenanceEventId
    ? await db.maintenanceEvent.findFirst({ where: { id: job.maintenanceEventId, vehicleId: vehicle.id } })
    : null;
  if (event) {
    await db.maintenanceEvent.update({ where: { id: event.id }, data: { status: "COMPLETED", completedAt: now } });
  }
  if (input.nextServiceKm || input.nextServiceMonths) {
    const base = input.mileage ?? vehicle.mileage;
    const dueDate = input.nextServiceMonths ? new Date(now) : null;
    dueDate?.setMonth(dueDate.getMonth() + input.nextServiceMonths!);
    await db.maintenanceEvent.create({
      data: {
        id: `next_${job.key}`,
        vehicleId: vehicle.id,
        category: "CARE",
        systemType: "CALENDAR",
        title: event?.title ?? job.service.name,
        titleAr: event?.titleAr ?? job.service.nameAr,
        source: "PARTNER",
        serviceKey: event?.serviceKey ?? job.service.routeKey,
        reason: `Next visit stated by ${job.partner.businessName}.`,
        reasonAr: `الموعد التالي كما حدده ${job.partner.businessName}.`,
        serviceCategory: job.service.category,
        intervalStartMileage: input.nextServiceKm ? base : null,
        dueMileage: input.nextServiceKm ? base + input.nextServiceKm : null,
        dueDate,
      },
    });
  }
}
