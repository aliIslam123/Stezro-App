import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function sha256(val: string) {
  return crypto.createHash("sha256").update(val).digest("hex");
}

async function main() {
  console.log("Seeding STERZO AUTOMOBILI database...");

  // 1. Super Admin
  const adminPasswordHash = await bcrypt.hash("SterzoAdmin@2026", 10);
  await prisma.user.upsert({
    where: { email: "admin@sterzo.eg" },
    update: { username: "admin" },
    create: {
      name: "Sterzo Super Admin",
      username: "admin",
      email: "admin@sterzo.eg",
      phone: "+201000000001",
      passwordHash: adminPasswordHash,
      accountType: "ADMIN",
    },
  });

  // 2. Customer: Mohamed Sherif
  const customerPasswordHash = await bcrypt.hash("SterzoCustomer@2026", 10);
  const customerUser = await prisma.user.upsert({
    where: { phone: "+201012345678" },
    update: { username: "msherif" },
    create: {
      name: "MOHAMED SHERIF",
      username: "msherif",
      phone: "+201012345678",
      email: "m.sherif@example.eg",
      passwordHash: customerPasswordHash,
      accountType: "CUSTOMER",
      preferredTheme: "dark",
      preferredLocale: "en",
      customer: {
        create: {
          city: "New Cairo",
          pointsBalance: 1250,
          approvedPoints: 1250,
        },
      },
    },
    include: { customer: true },
  });
  if (!customerUser.passwordHash) {
    await prisma.user.update({
      where: { id: customerUser.id },
      data: { passwordHash: customerPasswordHash },
    });
  }

  // 3. Partners
  const partnerPass = await bcrypt.hash("SterzoPartner@2026", 10);

  const partner1User = await prisma.user.upsert({
    where: { email: "bavarian@sterzo.eg" },
    update: { username: "bavarian" },
    create: {
      name: "Bavarian Auto Care",
      username: "bavarian",
      email: "bavarian@sterzo.eg",
      phone: "+201112223331",
      passwordHash: partnerPass,
      accountType: "PARTNER",
    },
  });

  const partner1 = await prisma.partner.upsert({
    where: { userId: partner1User.id },
    update: {},
    create: {
      userId: partner1User.id,
      businessName: "Bavarian Auto Care — New Cairo",
      businessNameAr: "بافاريان أوتو كير — القاهرة الجديدة",
      category: "SERVICE_BAY",
      phone: "+201112223331",
      email: "bavarian@sterzo.eg",
      description: "Certified BMW & German performance maintenance specialists.",
      isSterzoSelect: true,
      branches: {
        create: [
          {
            name: "Katameya Flagship Bay",
            nameAr: "فرع القطامية الرئيسي",
            city: "New Cairo",
            address: "Plot 42, Industrial Zone, Katameya, New Cairo",
            latitude: 29.9942,
            longitude: 31.4125,
            phone: "+201112223331",
          },
        ],
      },
    },
    include: { branches: true },
  });

  const partner2User = await prisma.user.upsert({
    where: { email: "roadside@sterzo.eg" },
    update: { username: "roadside" },
    create: {
      name: "Sterzo Roadside Elite",
      username: "roadside",
      email: "roadside@sterzo.eg",
      phone: "+201112223332",
      passwordHash: partnerPass,
      accountType: "PARTNER",
    },
  });

  const partner2 = await prisma.partner.upsert({
    where: { userId: partner2User.id },
    update: {},
    create: {
      userId: partner2User.id,
      businessName: "Sterzo Roadside Elite — Cairo & Sahel",
      businessNameAr: "ستيرزو للمساعدة على الطريق",
      category: "ROADSIDE",
      phone: "+201112223332",
      email: "roadside@sterzo.eg",
      description: "Flatbed low-clearance luxury recovery & emergency roadside response.",
      isSterzoSelect: true,
      branches: {
        create: [
          {
            name: "Heliopolis Dispatch Hub",
            nameAr: "مركز مصر الجديدة",
            city: "Cairo",
            address: "18 Orouba Axis, Heliopolis, Cairo",
            latitude: 30.0875,
            longitude: 31.3412,
            phone: "+201112223332",
          },
        ],
      },
    },
    include: { branches: true },
  });

  // 4. Service Catalog
  const serviceSeed = [
    { category: "SERVICE_BAY", name: "Routine Oil & Filter Service", nameAr: "صيانة الزيت والفلتر الدورية", requiresDiagnosticConfirmation: false, defaultDurationMinutes: 60 },
    { category: "SERVICE_BAY", name: "Comprehensive Diagnostic Check", nameAr: "فحص تشخيصي شامل", requiresDiagnosticConfirmation: true, defaultDurationMinutes: 90 },
    { category: "ROAD_READY", name: "Summer & Travel Readiness", nameAr: "تجهيز الصيف والسفر", requiresDiagnosticConfirmation: false, defaultDurationMinutes: 60 },
    { category: "DETAIL_BAY", name: "Full Body PPF & Ceramic Protection", nameAr: "حماية الطلاء PPF والسيراميك", requiresDiagnosticConfirmation: true, defaultDurationMinutes: 120 },
    { category: "PARTS_DESK", name: "OEM Parts Sourcing Inquiry", nameAr: "توفير قطع الغيار الأصلية", requiresDiagnosticConfirmation: true, defaultDurationMinutes: 30 },
    { category: "ROADSIDE", name: "Flatbed Safe Tow", nameAr: "سحب آمن بالونش المسطح", requiresDiagnosticConfirmation: false, defaultDurationMinutes: 45 },
  ];

  const services = [];
  for (const s of serviceSeed) {
    const existing = await prisma.serviceCatalog.findFirst({ where: { name: s.name } });
    if (existing) {
      services.push(existing);
    } else {
      services.push(await prisma.serviceCatalog.create({ data: s }));
    }
  }

  for (const s of services.slice(0, 5)) {
    await prisma.partnerService.upsert({
      where: {
        partnerId_branchId_serviceId: {
          partnerId: partner1.id,
          branchId: partner1.branches[0].id,
          serviceId: s.id,
        },
      },
      update: {},
      create: {
        partnerId: partner1.id,
        branchId: partner1.branches[0].id,
        serviceId: s.id,
      },
    });
  }

  // 5. Partner Availability Rules & Slots for next 7 days
  const branch1Id = partner1.branches[0].id;
  for (let day = 0; day < 7; day++) {
    await prisma.partnerAvailabilityRule.upsert({
      where: { branchId_dayOfWeek: { branchId: branch1Id, dayOfWeek: day } },
      update: {},
      create: {
        partnerId: partner1.id,
        branchId: branch1Id,
        dayOfWeek: day,
        openTime: "09:00",
        closeTime: "17:00",
        slotDurationMinutes: 60,
        dailyCapacity: 2,
        breakStart: "13:00",
        breakEnd: "14:00",
        isOpen: day !== 5, // closed Friday
      },
    });
  }

  const today = new Date();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(today.getTime() + i * 86400 * 1000);
    if (d.getUTCDay() === 5) continue;
    const dateStr = d.toISOString().slice(0, 10);
    for (const [startTime, endTime] of [
      ["09:00", "10:00"],
      ["10:00", "11:00"],
      ["11:00", "12:00"],
      ["14:00", "15:00"],
      ["15:00", "16:00"],
    ]) {
      await prisma.bookingSlot.upsert({
        where: { branchId_slotDate_startTime: { branchId: branch1Id, slotDate: dateStr, startTime } },
        update: {},
        create: {
          partnerId: partner1.id,
          branchId: branch1Id,
          slotDate: dateStr,
          startTime,
          endTime,
          capacity: 2,
          reservedCount: 0,
          status: "AVAILABLE",
        },
      });
    }
  }

  // 6. Vehicles: BMW M340i (Activated) + Porsche 911 Carrera (Unactivated with QR)
  const bmw = await prisma.vehicle.upsert({
    where: { sterzoId: "STZ-000023" },
    update: {},
    create: {
      sterzoId: "STZ-000023",
      vin: "WBA5U9C09R7N12345",
      make: "BMW",
      model: "M340i xDrive",
      year: 2024,
      color: "Tanzanite Blue II",
      plateNumber: "س ت ز 428",
      mileage: 18350,
      warrantyExpiresAt: new Date("2028-05-12T00:00:00Z"),
      insuranceExpiresAt: new Date("2027-02-01T00:00:00Z"),
      status: "ACTIVE",
      specificationsJson: JSON.stringify({
        engine: "3.0L TwinPower Turbo Inline-6 (B58)",
        power: "382 hp",
        transmission: "8-Speed M Steptronic",
        drivetrain: "xDrive AWD",
      }),
      blueprintJson: JSON.stringify({
        exterior: "Tanzanite Blue II Metallic",
        interior: "Vernasca Cognac Leather",
        packages: ["M Sport Pro", "Shadowline", "Harman Kardon Surround"],
      }),
      inspectionJson: JSON.stringify({
        inspector: "Sterzo Inspection Partner",
        date: "2026-05-12",
        summary: "Baseline verified — zero structural or mechanical anomalies.",
      }),
      diagnosticBaselineJson: JSON.stringify({
        batterySoh: "98%",
        brakePadFrontMm: "10.5mm",
        brakePadRearMm: "9.8mm",
        ecuStatus: "Clean — 0 Stored Faults",
      }),
      media: {
        create: [
          {
            mediaType: "IMAGE",
            title: "Hero Studio",
            filePath: "https://images.unsplash.com/photo-1555215695-3004980ad54e?auto=format&fit=crop&w=1200&q=80",
            displayOrder: 1,
          },
          {
            mediaType: "IMAGE",
            title: "Performance Detail",
            filePath: "https://images.unsplash.com/photo-1617531653332-bd46c24f2068?auto=format&fit=crop&w=1200&q=80",
            displayOrder: 2,
          },
          {
            mediaType: "VIDEO",
            title: "Delivery Film",
            filePath: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
            posterPath: "https://images.unsplash.com/photo-1555215695-3004980ad54e?auto=format&fit=crop&w=1200&q=80",
            displayOrder: 3,
          },
        ],
      },
    },
  });

  if (customerUser.customer) {
    const existingOwn = await prisma.vehicleOwnership.findFirst({
      where: { customerId: customerUser.customer.id, vehicleId: bmw.id },
    });
    if (!existingOwn) {
      await prisma.vehicleOwnership.create({
        data: {
          customerId: customerUser.customer.id,
          vehicleId: bmw.id,
          ownershipStatus: "ACTIVE",
        },
      });
    }

    const existingLog = await prisma.logbookRecord.findFirst({ where: { vehicleId: bmw.id } });
    if (!existingLog) {
      await prisma.logbookRecord.create({
        data: {
          vehicleId: bmw.id,
          customerId: customerUser.customer.id,
          chapter: "08_RECORDS",
          recordType: "Initial Inspection",
          recordDate: new Date("2026-05-12T10:00:00Z"),
          mileage: 12000,
          providerName: "Sterzo Inspection Partner",
          notes: "Full 140-point delivery baseline inspection completed.",
          verificationStatus: "VERIFIED",
        },
      });
    }

    const existingMaint = await prisma.maintenanceEvent.findFirst({ where: { vehicleId: bmw.id } });
    if (!existingMaint) {
      await prisma.maintenanceEvent.createMany({
        data: [
          {
            vehicleId: bmw.id,
            category: "CARE",
            systemType: "CALENDAR",
            title: "Oil Service",
            titleAr: "صيانة الزيت الدورية",
            description: "Scheduled synthetic oil & OEM filter replacement in 1,650 km.",
            dueDate: new Date(Date.now() + 29 * 86400 * 1000),
            dueMileage: 20000,
            status: "UPCOMING",
          },
          {
            vehicleId: bmw.id,
            category: "COVERAGE",
            systemType: "WARRANTY",
            title: "Comprehensive Insurance Renewal",
            titleAr: "تجديد التأمين الشامل",
            description: "Policy renewal reminder 45 days prior to expiry.",
            dueDate: new Date("2027-02-01T00:00:00Z"),
            status: "UPCOMING",
          },
          {
            vehicleId: bmw.id,
            category: "OWNERSHIP",
            systemType: "PRESERVATION",
            title: "Quarterly Mileage Check-In",
            titleAr: "تحديث عداد المسافات الربع سنوي",
            description: "Confirm current odometer reading to keep Pulse reminders accurate.",
            dueDate: new Date(Date.now() + 14 * 86400 * 1000),
            status: "UPCOMING",
          },
        ],
      });
    }
  }

  // Unactivated vehicle with demo QR token: STZ-QR-DEMO2026
  const porsche = await prisma.vehicle.upsert({
    where: { sterzoId: "STZ-000088" },
    update: {},
    create: {
      sterzoId: "STZ-000088",
      vin: "WP0AA2A92RS200088",
      make: "Porsche",
      model: "911 Carrera",
      year: 2025,
      color: "GT Silver Metallic",
      mileage: 420,
      status: "UNACTIVATED",
    },
  });

  const demoRawQr = "STZ-QR-DEMO2026";
  await prisma.qrActivationToken.upsert({
    where: { tokenHash: sha256(demoRawQr) },
    update: {},
    create: {
      vehicleId: porsche.id,
      tokenHash: sha256(demoRawQr),
      tokenPreview: "STZ-QR-DEM...2026",
      expiresAt: new Date(Date.now() + 90 * 86400 * 1000),
    },
  });

  // 7. Loyalty Rules & Rewards Catalog
  const existingRule = await prisma.loyaltyRule.findFirst({ where: { ruleType: "BASE_RATE" } });
  if (!existingRule) {
    await prisma.loyaltyRule.createMany({
      data: [
        { name: "Standard Sterzo Earn Rate", ruleType: "BASE_RATE", pointsPer100Egp: 10, multiplier: 1, activeStatus: true },
        { name: "Detail Bay 1.5x Multiplier", ruleType: "CATEGORY_MULTIPLIER", serviceCategory: "DETAIL_BAY", multiplier: 1.5, activeStatus: true },
        { name: "High-Value Service Bonus (>= 10,000 EGP)", ruleType: "THRESHOLD_BONUS", minInvoiceAmount: 10000, bonusPoints: 250, activeStatus: true },
      ],
    });
  }

  const existingReward = await prisma.reward.findFirst();
  if (!existingReward) {
    await prisma.reward.createMany({
      data: [
        {
          name: "1,000 EGP Maintenance Credit",
          nameAr: "رصيد صيانة بقيمة 1,000 جنيه",
          description: "Redeemable at any Sterzo Select service bay.",
          rewardType: "DISCOUNT",
          pointsRequired: 500,
          stockCount: 50,
        },
        {
          name: "Complimentary Interior & Exterior Detail",
          nameAr: "تنظيف وعناية شاملة مجانية",
          description: "Signature hand wash & cabin leather conditioning.",
          rewardType: "FREE_SERVICE",
          pointsRequired: 900,
          stockCount: 25,
        },
        {
          name: "Priority Flatbed Roadside Pass",
          nameAr: "أولوية النقل الآمن على الطريق",
          description: "One complimentary emergency flatbed recovery within Greater Cairo.",
          rewardType: "PARTNER_OFFER",
          pointsRequired: 1200,
          stockCount: 20,
        },
      ],
    });
  }

  console.log("Seed completed successfully!");
  console.log("Demo Accounts:");
  console.log("  Admin   : admin@sterzo.eg / SterzoAdmin@2026");
  console.log("  Partner : bavarian@sterzo.eg / SterzoPartner@2026");
  console.log("  Customer: m.sherif@example.eg / SterzoCustomer@2026");
  console.log("  Demo QR : STZ-QR-DEMO2026 (Porsche 911 Carrera STZ-000088)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
