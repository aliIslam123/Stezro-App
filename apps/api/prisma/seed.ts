import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { seedDemo } from "./demo.js";
import { seedDemoCare } from "./demo-care.js";
import { reviewArticles, seedArticles } from "./articles.js";
import { setUpCron } from "./cron.js";

/**
 * Runs on every deployment, so every step here must be safe to repeat:
 * it adds what is missing and never resets a password, a price or a setting.
 */

/** Runs a one-time step and remembers it. */
async function once(key: string, step: () => Promise<void>) {
  if (await prisma.appSetting.findUnique({ where: { key: `seed.${key}` } })) return;
  await step();
  await prisma.appSetting.create({ data: { key: `seed.${key}`, value: "true" } });
}

// [category, routeKey, name, nameAr, minutes, needs diagnostic confirmation, leaves a logbook record, name in the first release]
const CATALOG: Array<[string, string, string, string, number, boolean, boolean, string?]> = [
  ["SERVICE_BAY", "ROUTINE", "Routine Service", "الصيانة الدورية", 60, false, true, "Routine Oil & Filter Service"],
  ["SERVICE_BAY", "DEALER_SAFE", "Dealer-Safe Route", "مسار الوكيل الآمن", 120, false, true],
  ["SERVICE_BAY", "SPECIALIST", "Specialist Route", "مسار المتخصص", 90, true, true, "Comprehensive Diagnostic Check"],
  ["SERVICE_BAY", "PERFORMANCE", "Performance / Modified", "الأداء والتعديلات", 120, true, true],
  ["SERVICE_BAY", "SECOND_OPINION", "Second Opinion", "رأي ثانٍ", 60, true, true],
  ["ROAD_READY", "SUMMER", "Summer Readiness", "تجهيز الصيف", 60, false, true, "Summer & Travel Readiness"],
  ["ROAD_READY", "WINTER", "Winter Readiness", "تجهيز الشتاء", 60, false, true],
  ["ROAD_READY", "ROAD_TRIP", "Road Trip Readiness", "تجهيز السفر", 60, false, true],
  ["ROAD_READY", "LONG_STORAGE", "Long Storage Readiness", "تجهيز التخزين الطويل", 60, false, true],
  ["ROAD_READY", "PERFORMANCE_DAY", "Performance Day Readiness", "تجهيز يوم الحلبة", 90, false, true],
  ["DETAIL_BAY", "CAR_WASH", "Car Wash", "غسيل السيارة", 45, false, false],
  ["DETAIL_BAY", "DETAILING", "Detailing", "التلميع والعناية الشاملة", 240, false, false],
  ["DETAIL_BAY", "PPF", "PPF", "فيلم حماية الطلاء", 480, true, true, "Full Body PPF & Ceramic Protection"],
  ["DETAIL_BAY", "CERAMIC", "Ceramic Coating", "طلاء السيراميك", 480, true, true],
  ["DETAIL_BAY", "INTERIOR_CARE", "Interior Care", "العناية بالمقصورة", 120, false, false],
  ["DETAIL_BAY", "EXTERIOR_CARE", "Exterior Care", "العناية الخارجية", 120, false, false],
  ["ROADSIDE", "SAFE_TOW", "Safe Tow", "سحب آمن", 45, false, true, "Flatbed Safe Tow"],
  ["ROADSIDE", "JUMP_START", "Jump Start", "تشغيل البطارية بالوصلة", 30, false, false],
  ["ROADSIDE", "FLAT_TYRE", "Flat Tyre", "إطار مثقوب", 30, false, false],
  ["ROADSIDE", "BATTERY_EMERGENCY", "Battery Emergency", "طوارئ البطارية", 45, false, true],
  ["ROADSIDE", "FUEL_ASSISTANCE", "Fuel Assistance", "توصيل وقود", 30, false, false],
];

async function seedCatalog() {
  for (const [i, [category, routeKey, name, nameAr, minutes, diagnostic, record, oldName]] of CATALOG.entries()) {
    const existing = await prisma.serviceCatalog.findFirst({
      where: { category, OR: [{ routeKey }, ...(oldName ? [{ name: oldName }] : [])] },
    });
    const data = {
      category, routeKey, name, nameAr, displayOrder: i, createsRecord: record,
      requiresDiagnosticConfirmation: diagnostic, defaultDurationMinutes: minutes,
    };
    if (existing) await prisma.serviceCatalog.update({ where: { id: existing.id }, data });
    else await prisma.serviceCatalog.create({ data });
  }
  // Parts are requested as products now, not booked as an appointment.
  await prisma.serviceCatalog.updateMany({ where: { category: "PARTS_DESK" }, data: { activeStatus: false } });
}

/**
 * Owner Privileges. One point is one Egyptian pound, 2 points per 100 EGP is a 2% return.
 * The first release gave 10 per 100 with a 1,000 EGP credit for 500 points, which is 20% back
 * on every invoice. Balances already earned are kept.
 */
async function seedPrivileges() {
  await prisma.loyaltyRule.updateMany({
    where: {
      name: { in: ["Standard Sterzo Earn Rate", "Detail Bay 1.5x Multiplier", "High-Value Service Bonus (>= 10,000 EGP)"] },
    },
    data: { activeStatus: false },
  });
  await prisma.reward.updateMany({
    where: {
      name: { in: ["1,000 EGP Maintenance Credit", "Complimentary Interior & Exterior Detail", "Priority Flatbed Roadside Pass"] },
    },
    data: { activeStatus: false },
  });
  await prisma.loyaltyRule.createMany({
    data: [
      { name: "2 points for every EGP 100", ruleType: "BASE_RATE", pointsPer100Egp: 2, maxPoints: 2000 },
      { name: "Detail Bay earns 1.5x", ruleType: "CATEGORY_MULTIPLIER", serviceCategory: "DETAIL_BAY", multiplier: 1.5 },
      { name: "+100 points from EGP 20,000", ruleType: "THRESHOLD_BONUS", minInvoiceAmount: 20000, bonusPoints: 100 },
    ],
  });
  await prisma.reward.createMany({
    data: [
      {
        name: "Premium hand wash", nameAr: "غسيل يدوي فاخر",
        description: "Exterior hand wash and interior vacuum.", descriptionAr: "غسيل خارجي يدوي وتنظيف داخلي بالمكنسة.",
        rewardType: "FREE_SERVICE", pointsRequired: 300, valueEgp: 300,
      },
      {
        name: "EGP 500 service credit", nameAr: "رصيد صيانة 500 جنيه",
        description: "Taken off your bill at any Sterzo partner.", descriptionAr: "يُخصم من فاتورتك لدى أي شريك لستيرزو.",
        rewardType: "DISCOUNT", pointsRequired: 500, valueEgp: 500,
      },
      {
        name: "Interior detail", nameAr: "عناية كاملة بالمقصورة",
        description: "Deep interior clean with leather care.", descriptionAr: "تنظيف داخلي عميق مع العناية بالجلد.",
        rewardType: "FREE_SERVICE", pointsRequired: 900, valueEgp: 900,
      },
      {
        name: "Flatbed tow in Greater Cairo", nameAr: "سحب بالونش المسطح داخل القاهرة الكبرى",
        description: "One flatbed tow when you need it.", descriptionAr: "سحبة واحدة على ونش مسطح وقت الحاجة.",
        rewardType: "PARTNER_OFFER", pointsRequired: 1500, valueEgp: 1500,
      },
    ],
  });
}

/** Moves the two dates of the first release into the Warranty Wallet, for every vehicle that has them. */
async function moveCoverageDates() {
  const vehicles = await prisma.vehicle.findMany({
    where: { OR: [{ warrantyExpiresAt: { not: null } }, { insuranceExpiresAt: { not: null } }] },
  });
  for (const v of vehicles) {
    const items = [
      { key: "warranty", type: "MANUFACTURER_WARRANTY", title: "Manufacturer warranty", titleAr: "ضمان الشركة المصنعة", expiryDate: v.warrantyExpiresAt },
      { key: "insurance", type: "INSURANCE", title: "Comprehensive insurance", titleAr: "تأمين شامل", expiryDate: v.insuranceExpiresAt },
    ];
    for (const { key, ...item } of items) {
      if (!item.expiryDate) continue;
      const sourceKey = `legacy_${key}_${v.id}`;
      await prisma.coverageItem.upsert({ where: { sourceKey }, update: {}, create: { ...item, sourceKey, vehicleId: v.id } });
    }
  }
}

/** Points are not part of the launch. Balances and history stay in the database; nobody is told about them. */
async function switchPrivilegesOff() {
  await prisma.appSetting.upsert({
    where: { key: "privilegesEnabled" }, update: { value: "false" }, create: { key: "privilegesEnabled", value: "false" },
  });
  await prisma.notification.updateMany({
    where: { type: "INVOICE_REVIEWED", title: { contains: "point" } },
    data: { title: "Invoice verified", titleAr: "تم اعتماد الفاتورة", deepLink: "/logbook" },
  });
  await prisma.notification.deleteMany({ where: { deepLink: { startsWith: "/privileges" } } });
}

/** Links old Logbook records to their service, so a maintenance rule can count from them. */
async function linkRecordsToServices() {
  const services = await prisma.serviceCatalog.findMany({ where: { routeKey: { not: null } } });
  for (const s of services) {
    const names = [s.name, ...(s.nameAr ? [s.nameAr] : []), ...(s.routeKey === "ROUTINE" ? ["Service A", "Service B", "Oil Service", "Oil & Filter Service"] : [])];
    await prisma.logbookRecord.updateMany({ where: { serviceKey: null, recordType: { in: names } }, data: { serviceKey: s.routeKey } });
  }
}

async function main() {
  const admin = await prisma.user.findFirst({ where: { accountType: "ADMIN" } });
  if (!admin) {
    await prisma.user.create({
      data: {
        name: "Sterzo Admin",
        username: "admin",
        email: "admin@sterzo.eg",
        passwordHash: await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || "SterzoAdmin@2026", 10),
        accountType: "ADMIN",
      },
    });
  }
  await prisma.user.updateMany({ where: { email: "admin@sterzo.eg", username: null }, data: { username: "admin" } });

  await seedCatalog();
  await once("privileges-v2", seedPrivileges);
  await once("coverage-dates", moveCoverageDates);
  await once("articles-v1", seedArticles);
  await once("articles-v2", reviewArticles);
  await once("privileges-off", switchPrivilegesOff);

  if (process.env.SEED_DEMO !== "false") await once("demo-v2", seedDemo);
  await once("service-keys", linkRecordsToServices);
  if (process.env.SEED_DEMO !== "false") await once("demo-v3", seedDemoCare);
  await setUpCron();
  console.log("Seed completed.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
