import { prisma } from "../src/lib/prisma.js";
import { DAY, syncPulse } from "../src/lib/ownership.js";
import { bookingStart, syncBookingReminders, syncReminder } from "../src/lib/schedule.js";
import { cairoToday, generateSlots } from "../src/lib/slots.js";

/**
 * Examples for the parts added after the first demo: maintenance rules, reminders, extra work,
 * feedback and a reported issue. Runs once and only touches the demo accounts.
 */
const now = Date.now();
const inDays = (n: number) => new Date(now + n * DAY);
const dateStr = (n: number) => inDays(n).toISOString().slice(0, 10);

export async function seedDemoCare() {
  const customerOf = (username: string) => prisma.customer.findFirst({ where: { user: { username } }, include: { ownerships: { where: { ownershipStatus: "ACTIVE" }, include: { vehicle: true } } } });
  const [sherif, nour, karim] = await Promise.all([customerOf("msherif"), customerOf("nhassan"), customerOf("kadel")]);
  const admin = await prisma.user.findFirstOrThrow({ where: { accountType: "ADMIN" } });
  const car = (c: typeof sherif, make: string) => c?.ownerships.find((o) => o.vehicle.make.toLowerCase() === make.toLowerCase());
  const bmw = car(sherif, "BMW");
  const merc = car(nour, "Mercedes-Benz");
  const cayenne = car(karim, "Porsche");
  if (!sherif || !nour || !karim || !bmw || !merc || !cayenne) return;

  if (!bmw.vehicle.signatureHandoverAt) await prisma.vehicle.update({ where: { id: bmw.vehicleId }, data: { signatureHandoverAt: inDays(-64) } });

  // ----- Maintenance rules. Sample intervals for the demo, and labelled so everywhere they appear. -----
  const source = "Sample interval for the demo. Confirm against the manufacturer's schedule.";
  const rule = (id: string, make: string, title: string, titleAr: string, serviceKey: string, intervalKm: number | null, intervalMonths: number | null, status: string) => ({
    id: `demo_${id}`, make, title, titleAr, serviceKey, intervalKm, intervalMonths, source, status,
    ...(status === "APPROVED" ? { approvedById: admin.id, approvedAt: new Date() } : {}),
  });
  await prisma.maintenanceRule.createMany({
    data: [
      rule("bmwoil", "BMW", "Oil Service", "صيانة الزيت", "ROUTINE", 10_000, 12, "APPROVED"),
      rule("mercoil", "Mercedes-Benz", "Service A", "صيانة A", "ROUTINE", 10_000, 12, "APPROVED"),
      rule("porscheoil", "Porsche", "Oil Service", "صيانة الزيت", "ROUTINE", 10_000, 12, "APPROVED"),
      rule("minioil", "MINI", "Oil Service", "صيانة الزيت", "ROUTINE", 10_000, 12, "APPROVED"),
      rule("bmwsummer", "BMW", "Summer readiness", "تجهيز الصيف", "SUMMER", null, 12, "DRAFT"),
    ],
    skipDuplicates: true,
  });
  // The rules replace the two dates that were typed in by hand for the first demo.
  await prisma.maintenanceEvent.updateMany({
    where: { vehicleId: { in: [bmw.vehicleId, merc.vehicleId] }, OR: [{ id: { in: ["demo_e_oil", "demo_e_mercoil"] } }, { title: { in: ["Oil Service", "Service A"] }, ruleId: null }], status: { in: ["UPCOMING", "ACTION_REQUIRED"] } },
    data: { status: "DISMISSED" },
  });
  await prisma.logbookRecord.createMany({
    data: [
      {
        id: "demo_r_bmwoil", vehicleId: bmw.vehicleId, customerId: sherif.id, recordType: "Routine Service", serviceKey: "ROUTINE", recordDate: inDays(-336), mileage: 12_000,
        providerName: "Sterzo Inspection", sourceType: "STERZO", verificationStatus: "VERIFIED", notes: "Read from the service book before handover.",
      },
    ],
    skipDuplicates: true,
  });

  // ----- Personal reminders -----
  const reminder = (id: string, o: typeof bmw, title: string, notes: string | null, days: number, time: string, recurrence: string, leadMinutes: number) => ({
    id: `demo_rem_${id}`, customerId: o.customerId, vehicleId: o.vehicleId, ownershipId: o.id, title, notes, localDate: dateStr(days), localTime: time, recurrence, leadMinutes,
    dueAt: bookingStart({ preferredDate: dateStr(days), preferredTime: time })!,
  });
  await prisma.personalReminder.createMany({
    data: [
      reminder("tyre", bmw, "أضبط ضغط الإطارات", "وهي باردة، قبل المشوار", 2, "09:00", "MONTHLY", 60),
      reminder("lic", bmw, "أجهز ورق السفر للساحل", null, 9, "18:00", "NONE", 1440),
      reminder("merc", merc, "تجديد اشتراك الجراج", null, 6, "12:00", "MONTHLY", 1440),
    ],
    skipDuplicates: true,
  });
  for (const id of ["tyre", "lic", "merc"]) await syncReminder(`demo_rem_${id}`);

  // ----- An appointment in the coming days, even when the first demo is weeks old -----
  const wash = await prisma.booking.findUnique({ where: { id: "demo_b_wash" }, include: { slot: true } });
  if (wash && wash.status === "CONFIRMED" && (bookingStart(wash)?.getTime() ?? 0) < now + DAY && wash.branchId) {
    await generateSlots(wash.branchId, cairoToday(), 28);
    const slot = await prisma.bookingSlot.findFirst({
      where: { branchId: wash.branchId, status: "AVAILABLE", slotDate: { gte: dateStr(3) }, startTime: { gte: "11:00" } },
      orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
    });
    if (slot) {
      await prisma.booking.update({ where: { id: wash.id }, data: { slotId: slot.id, preferredDate: slot.slotDate, preferredTime: slot.startTime } });
      await prisma.bookingSlot.update({ where: { id: slot.id }, data: { reservedCount: { increment: 1 }, ...(slot.reservedCount + 1 >= slot.capacity ? { status: "FULL" } : {}) } });
    }
  }
  await prisma.partnerService.updateMany({
    where: { service: { routeKey: "EXTERIOR_CARE" } },
    data: { durationMinutes: 120, preparation: "من فضلك فرّغ الشنطة وشيل حاجاتك المهمة قبل ما تيجي." },
  });
  await prisma.booking.updateMany({
    where: { id: "demo_b_wash", preparation: null },
    data: { expectedMinutes: 120, preparation: "من فضلك فرّغ الشنطة وشيل حاجاتك المهمة قبل ما تيجي." },
  });

  // ----- Extra work waiting for the owner's answer -----
  const detailing = await prisma.booking.findUnique({ where: { id: "demo_b_merc" }, include: { customer: true, partner: true } });
  if (detailing?.status === "IN_PROGRESS") {
    await prisma.workQuote.createMany({
      data: [{ bookingId: detailing.id, version: 1, reason: "إزالة بقع أسفلت من الأبواب السفلية وتلميعها", originalEgp: 3500, additionalEgp: 900, totalEgp: 4400, expiresAt: inDays(10) }],
      skipDuplicates: true,
    });
    await prisma.notification.createMany({
      data: [{
        id: "demo_n_work", userId: detailing.customer.userId, vehicleId: detailing.vehicleId, type: "BOOKING_UPDATED", priority: 2, isAction: true,
        title: "Extra work needs your approval", titleAr: "شغل إضافي يحتاج موافقتك",
        body: `${detailing.partner.businessName}: +EGP 900, total EGP 4,400.`, bodyAr: `${detailing.partner.businessNameAr ?? detailing.partner.businessName}: +900 جنيه، الإجمالي 4,400 جنيه.`,
        deepLink: `/bookings/${detailing.id}`, referenceId: detailing.id,
      }],
      skipDuplicates: true,
    });
  }
  // The questions of the first demo now sit at the top until they are answered.
  await prisma.notification.updateMany({ where: { id: { in: ["demo_n_s1", "demo_n_s2", "demo_n_p1"] } }, data: { isAction: true, priority: 2 } });
  for (const [id, referenceId] of [["demo_n_s1", "demo_b_spec"], ["demo_n_s2", "demo_pr_key"], ["demo_n_p1", "demo_b_mini"]]) {
    await prisma.notification.updateMany({ where: { id }, data: { referenceId } });
  }

  // ----- Feedback and an issue -----
  const done = await prisma.booking.findUnique({ where: { id: "demo_b_check" } });
  const cay = await prisma.booking.findUnique({ where: { id: "demo_b_cay" }, include: { service: true } });
  if (done) {
    await prisma.serviceFeedback.createMany({
      data: [{ jobKey: `booking:${done.id}`, customerId: done.customerId, partnerId: done.partnerId, rating: 5, comment: "شرحوا المشكلة بالتفصيل ورجعولي القطعة القديمة." }],
      skipDuplicates: true,
    });
  }
  if (cay && !(await prisma.issueReport.findUnique({ where: { id: "demo_is_cay" } }))) {
    await prisma.issueReport.create({
      data: {
        id: "demo_is_cay", reference: "IS-D00001", jobKey: `booking:${cay.id}`, jobLabel: `${cay.reference} · ${cay.service.name}`, jobLabelAr: `${cay.reference} · ${cay.service.nameAr ?? cay.service.name}`,
        customerId: cay.customerId, partnerId: cay.partnerId, category: "PRICE", status: "SUBMITTED", description: "الفاتورة ظهرت مرتين بنفس المبلغ. محتاج أتأكد إني دافع مرة واحدة بس.",
      },
    });
  }

  const confirmed = await prisma.booking.findMany({ where: { status: "CONFIRMED" }, select: { id: true } });
  for (const b of confirmed) await syncBookingReminders(b.id);
  for (const v of await prisma.vehicle.findMany({ where: { ownerships: { some: { ownershipStatus: "ACTIVE" } } }, select: { id: true } })) await syncPulse(v.id);
}
