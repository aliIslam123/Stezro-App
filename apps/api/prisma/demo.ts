import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { getObject, putObject } from "../src/lib/storage.js";
import { DAY, syncPulse } from "../src/lib/ownership.js";
import { pointsFor } from "../src/lib/points.js";
import { generateSlots, cairoToday } from "../src/lib/slots.js";

/**
 * Example customers, partners and activity for the Egyptian market.
 * Runs once. Every row has a fixed id or natural key, so a half-finished run can be repeated.
 * Turn it off in a real launch with SEED_DEMO=false.
 */

const now = Date.now();
const inDays = (n: number) => new Date(now + n * DAY);
const dateStr = (n: number) => inDays(n).toISOString().slice(0, 10);

const FILES = path.join(path.dirname(fileURLToPath(import.meta.url)), "demo");
const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".mp4": "video/mp4", ".pdf": "application/pdf" };

async function uploadFiles() {
  for (const name of fs.readdirSync(FILES)) {
    const key = `private/demo/${name}`;
    if (await getObject(key)) continue;
    await putObject(key, fs.readFileSync(path.join(FILES, name)), MIME[path.extname(name)]);
  }
}
const file = (name: string) => `private/demo/${name}`;

// ---------- People ----------

async function account(
  type: "CUSTOMER" | "PARTNER",
  a: { username: string; name: string; email: string; phone: string; password: string; locale?: string; mustChange?: boolean }
) {
  const found = await prisma.user.findFirst({ where: { OR: [{ username: a.username }, { email: a.email }] } });
  if (found) return found;
  return prisma.user.create({
    data: {
      name: a.name,
      username: a.username,
      email: a.email,
      phone: a.phone,
      passwordHash: await bcrypt.hash(a.password, 10),
      mustChangePassword: a.mustChange ?? false,
      preferredLocale: a.locale ?? "en",
      accountType: type,
    },
  });
}

async function customer(a: Omit<Parameters<typeof account>[1], "password">, city: string) {
  const user = await account("CUSTOMER", { ...a, password: "SterzoCustomer@2026" });
  const c = await prisma.customer.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, city } });
  return { ...c, userId: user.id };
}

type Offer = { key: string; price?: number; instant?: boolean; km?: [number, number]; notes?: string };

async function partner(p: {
  username: string; name: string; nameAr: string; category: string; phone: string; description: string;
  select: boolean; cover: string; commission: number; makes?: string;
  branch: { name: string; nameAr: string; city: string; address: string; lat: number; lng: number };
  hours?: { open: string; close: string; minutes: number; capacity: number; closedDay?: number };
  offers: Offer[];
}) {
  const email = `${p.username}@sterzo.eg`;
  const user = await account("PARTNER", { username: p.username, name: p.name, email, phone: p.phone, password: "SterzoPartner@2026" });
  const row = await prisma.partner.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id, businessName: p.name, businessNameAr: p.nameAr, category: p.category, phone: p.phone, email,
      description: p.description, isSterzoSelect: p.select,
    },
  });
  if (!row.coverPath) await prisma.partner.update({ where: { id: row.id }, data: { coverPath: file(p.cover), commissionPct: p.commission } });
  const branch =
    (await prisma.partnerBranch.findFirst({ where: { partnerId: row.id } })) ??
    (await prisma.partnerBranch.create({
      data: {
        partnerId: row.id, name: p.branch.name, nameAr: p.branch.nameAr, city: p.branch.city, address: p.branch.address,
        latitude: p.branch.lat, longitude: p.branch.lng, phone: p.phone,
      },
    }));

  for (const o of p.offers) {
    const service = await prisma.serviceCatalog.findFirstOrThrow({ where: { routeKey: o.key } });
    const key = { partnerId: row.id, branchId: branch.id, serviceId: service.id };
    const data = {
      priceModel: o.km ? "DISTANCE" : o.price ? "FIXED" : "QUOTE",
      priceEgp: o.price ?? null,
      includedKm: o.km?.[0] ?? null,
      perKmEgp: o.km?.[1] ?? null,
      instantBooking: o.instant ?? false,
      compatibleMakes: p.makes ?? "",
      notes: o.notes ?? null,
      activeStatus: true,
    };
    await prisma.partnerService.upsert({ where: { partnerId_branchId_serviceId: key }, update: data, create: { ...key, ...data } });
  }

  if (p.hours) {
    for (let day = 0; day < 7; day++) {
      await prisma.partnerAvailabilityRule.upsert({
        where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: day } },
        update: {},
        create: {
          partnerId: row.id, branchId: branch.id, dayOfWeek: day, openTime: p.hours.open, closeTime: p.hours.close,
          slotDurationMinutes: p.hours.minutes, dailyCapacity: p.hours.capacity, breakStart: "14:00", breakEnd: "15:00",
          isOpen: day !== (p.hours.closedDay ?? 5),
        },
      });
    }
    await generateSlots(branch.id, cairoToday(), 28);
  }
  return { ...row, branchId: branch.id };
}

// ---------- Vehicles ----------

type VehicleSeed = {
  sterzoId: string; vin: string; make: string; model: string; year: number; color: string; plate?: string;
  mileage: number; mileageDaysAgo: number; handoverDaysAgo?: number;
  listingStatus?: string; listPriceEgp?: number;
  specs?: object; blueprint?: object; about?: object; engineering?: object; inspection?: object; diagnostic?: object;
};

async function vehicle(v: VehicleSeed, ownerId?: string) {
  const details = {
    specificationsJson: JSON.stringify(v.specs ?? {}),
    blueprintJson: JSON.stringify(v.blueprint ?? {}),
    aboutJson: JSON.stringify(v.about ?? {}),
    engineeringJson: JSON.stringify(v.engineering ?? {}),
    inspectionJson: JSON.stringify(v.inspection ?? {}),
    diagnosticBaselineJson: JSON.stringify(v.diagnostic ?? {}),
    color: v.color,
    mileageUpdatedAt: inDays(-v.mileageDaysAgo),
    signatureHandoverAt: v.handoverDaysAgo === undefined ? null : inDays(-v.handoverDaysAgo),
    listingStatus: v.listingStatus ?? (ownerId ? "SOLD" : "NONE"),
    listPriceEgp: v.listPriceEgp ?? null,
  };
  const row = await prisma.vehicle.upsert({
    where: { sterzoId: v.sterzoId },
    update: details,
    create: {
      ...details, sterzoId: v.sterzoId, vin: v.vin, make: v.make, model: v.model, year: v.year, plateNumber: v.plate,
      mileage: v.mileage, status: ownerId ? "ACTIVE" : "UNACTIVATED",
    },
  });
  if (ownerId) {
    const owned = await prisma.vehicleOwnership.findFirst({ where: { vehicleId: row.id, ownershipStatus: "ACTIVE" } });
    if (!owned) {
      await prisma.vehicleOwnership.create({ data: { vehicleId: row.id, customerId: ownerId, linkedAt: inDays(-(v.handoverDaysAgo ?? 30)) } });
    }
  }
  return row;
}

const readings = (vehicleId: string, prefix: string, rows: Array<[number, number, string]>) =>
  prisma.mileageReading.createMany({
    data: rows.map(([daysAgo, value, source], i) => ({ id: `demo_${prefix}_km${i}`, vehicleId, value, source, recordedAt: inDays(-daysAgo) })),
    skipDuplicates: true,
  });

// ---------- Story ----------

export async function seedDemo() {
  await uploadFiles();

  const sherif = await customer({ username: "msherif", name: "Mohamed Sherif", email: "m.sherif@example.eg", phone: "+201012345678" }, "New Cairo");
  const nour = await customer({ username: "nhassan", name: "Nour Hassan", email: "n.hassan@example.eg", phone: "+201000000102", locale: "ar" }, "Sheikh Zayed");
  const karim = await customer({ username: "kadel", name: "Karim Adel", email: "k.adel@example.eg", phone: "+201000000103" }, "Maadi");
  const laila = await customer({ username: "lfarouk", name: "Laila Farouk", email: "l.farouk@example.eg", phone: "+201000000104", locale: "ar", mustChange: true }, "Heliopolis");

  const hours = { open: "09:00", close: "18:00", minutes: 60, capacity: 2 };
  const bavarian = await partner({
    username: "bavarian", name: "Bavarian Auto Care", nameAr: "بافاريان أوتو كير", category: "SERVICE_BAY", phone: "+201112223331",
    description: "BMW and MINI service and diagnostics.", select: true, cover: "workshop.jpg", commission: 8, makes: "BMW,MINI",
    branch: { name: "Katameya", nameAr: "القطامية", city: "New Cairo", address: "Industrial Zone, Katameya, New Cairo", lat: 29.9942, lng: 31.4125 },
    hours,
    offers: [
      { key: "ROUTINE", price: 6500, instant: true, notes: "Oil, filter and a 20-point visual check." },
      { key: "DEALER_SAFE" }, { key: "SPECIALIST" }, { key: "PERFORMANCE" }, { key: "SECOND_OPINION", price: 1200, instant: true },
      { key: "SUMMER", price: 1500, instant: true }, { key: "ROAD_TRIP", price: 1500, instant: true }, { key: "PERFORMANCE_DAY" },
    ],
  });
  const zayed = await partner({
    username: "zayedmotors", name: "Zayed Motor Works", nameAr: "زايد موتور وركس", category: "SERVICE_BAY", phone: "+201000000202",
    description: "Multi-brand European workshop.", select: true, cover: "workshop.jpg", commission: 10,
    branch: { name: "Sheikh Zayed", nameAr: "الشيخ زايد", city: "Giza", address: "26th of July Corridor, Sheikh Zayed", lat: 30.0444, lng: 30.9876 },
    hours: { ...hours, open: "10:00", close: "19:00" },
    offers: [
      { key: "ROUTINE", price: 5800, instant: true, notes: "Oil, filter and fluids check." }, { key: "SPECIALIST" },
      { key: "SECOND_OPINION", price: 900, instant: true }, { key: "SUMMER", price: 1250, instant: true },
      { key: "WINTER", price: 1250, instant: true }, { key: "ROAD_TRIP", price: 1250, instant: true }, { key: "LONG_STORAGE" },
    ],
  });
  const nacre = await partner({
    username: "nacre", name: "Nacre Detailing Studio", nameAr: "ناكر للعناية بالسيارات", category: "DETAIL_BAY", phone: "+201000000203",
    description: "Paint care, ceramic and protection film.", select: true, cover: "detailing.jpg", commission: 12,
    branch: { name: "Fifth Settlement", nameAr: "التجمع الخامس", city: "New Cairo", address: "South 90th Street, New Cairo", lat: 30.0131, lng: 31.4289 },
    hours: { open: "10:00", close: "22:00", minutes: 60, capacity: 3 },
    offers: [
      { key: "CAR_WASH", price: 350, instant: true }, { key: "DETAILING", price: 3500, instant: true },
      { key: "INTERIOR_CARE", price: 1800, instant: true }, { key: "EXTERIOR_CARE", price: 1600, instant: true },
      { key: "CERAMIC", notes: "Price depends on size and paint condition." }, { key: "PPF", notes: "Price depends on coverage." },
    ],
  });
  const parts = await partner({
    username: "nileparts", name: "Nile OE Parts", nameAr: "النيل لقطع الغيار الأصلية", category: "PARTS_DESK", phone: "+201000000204",
    description: "Original and OE parts, matched by VIN.", select: true, cover: "parts.jpg", commission: 5,
    branch: { name: "Nasr City", nameAr: "مدينة نصر", city: "Cairo", address: "Nasr City, Cairo", lat: 30.0561, lng: 31.3301 },
    offers: [],
  });
  const road = await partner({
    username: "roadside", name: "Sterzo Roadside Elite", nameAr: "ستيرزو للمساعدة على الطريق", category: "ROADSIDE", phone: "+201112223332",
    description: "Flatbed recovery and roadside help.", select: true, cover: "bmw-delivery.jpg", commission: 10,
    branch: { name: "Heliopolis", nameAr: "مصر الجديدة", city: "Cairo", address: "Orouba Axis, Heliopolis, Cairo", lat: 30.0875, lng: 31.3412 },
    offers: [
      { key: "SAFE_TOW", price: 900, km: [10, 35], notes: "First 10 km included, then EGP 35 per km." },
      { key: "JUMP_START", price: 450 }, { key: "FLAT_TYRE", price: 400 }, { key: "BATTERY_EMERGENCY", price: 500 }, { key: "FUEL_ASSISTANCE", price: 450 },
    ],
  });
  const delta = await partner({
    username: "deltarescue", name: "Delta Rescue", nameAr: "دلتا للإنقاذ", category: "ROADSIDE", phone: "+201000000206",
    description: "Recovery for west Cairo and the Alexandria road.", select: false, cover: "bmw-delivery.jpg", commission: 10,
    branch: { name: "6th of October", nameAr: "السادس من أكتوبر", city: "Giza", address: "6th of October City, Giza", lat: 29.9737, lng: 30.9439 },
    offers: [{ key: "SAFE_TOW" }, { key: "JUMP_START", price: 400 }, { key: "FLAT_TYRE", price: 350 }, { key: "FUEL_ASSISTANCE", price: 400 }],
  });

  await prisma.product.createMany({
    data: [
      { id: "demo_p_key", kind: "ACCESSORY", category: "INTERIOR", name: "Key Case", nameAr: "جراب مفتاح", brand: "VETTIVO", priceEgp: 1450, imagePath: file("key-case.jpg"), description: "Full-grain leather, hand stitched.", descriptionAr: "جلد طبيعي بخياطة يدوية." },
      { id: "demo_p_org", kind: "ACCESSORY", category: "INTERIOR", name: "Interior Organizer", nameAr: "منظم داخلي", priceEgp: 980, imagePath: file("organizer.jpg"), description: "Keeps the boot tidy on every trip.", descriptionAr: "يحافظ على ترتيب الشنطة في كل رحلة." },
      { id: "demo_p_kit", kind: "ACCESSORY", category: "CARE", name: "Detailing Kit", nameAr: "طقم عناية", priceEgp: 1250, imagePath: file("care-kit.jpg"), description: "Shampoo, quick detailer and a microfibre towel.", descriptionAr: "شامبو وملمع سريع وفوطة مايكروفايبر." },
      { id: "demo_p_mount", kind: "ACCESSORY", category: "INTERIOR", name: "Phone Mount", nameAr: "حامل موبايل", priceEgp: 650, imagePath: file("phone-mount.jpg"), installationOffered: true, description: "Magnetic vent mount.", descriptionAr: "حامل مغناطيسي لفتحة التكييف." },
      { id: "demo_p_oilf", kind: "PART", category: "FILTERS", name: "Oil Filter", nameAr: "فلتر زيت", brand: "MANN", priceEgp: 850, compatibleMakes: "BMW,MINI" },
      { id: "demo_p_cabin", kind: "PART", category: "FILTERS", name: "Cabin Filter", nameAr: "فلتر تكييف", brand: "MAHLE", priceEgp: 1100 },
      { id: "demo_p_pads", kind: "PART", category: "BRAKES", name: "Front Brake Pads", nameAr: "تيل فرامل أمامي", brand: "Brembo" },
      { id: "demo_p_batt", kind: "PART", category: "BATTERY", name: "AGM Battery 80 Ah", nameAr: "بطارية AGM ‏80 أمبير", brand: "VARTA", priceEgp: 9800, installationOffered: true },
      { id: "demo_p_tyre", kind: "PART", category: "TYRES", name: "225/40 R19 Run-Flat", nameAr: "إطار ‎225/40 R19‎ ران فلات", brand: "Bridgestone", installationOffered: true, compatibleMakes: "BMW,Mercedes-Benz" },
    ].map((p) => ({ ...p, partnerId: parts.id })),
    skipDuplicates: true,
  });

  // ----- Cars -----

  const bmw = await vehicle(
    {
      sterzoId: "STZ-000023", vin: "WBA5U9C09R7N12345", make: "BMW", model: "M340i", year: 2024, color: "Alpine White", plate: "س ت ز 428",
      mileage: 18350, mileageDaysAgo: 6, handoverDaysAgo: 62,
      specs: { Engine: "3.0 L inline-6 turbo (B58)", Power: "382 hp", Torque: "500 Nm", Transmission: "8-speed automatic", Drivetrain: "xDrive all-wheel drive", "0-100 km/h": "4.4 s", "Fuel tank": "59 L" },
      blueprint: { Exterior: "Alpine White", Interior: "Black Vernasca leather", Wheels: "19-inch M double-spoke", Packages: ["M Sport package", "Shadowline trim"], Options: ["Adaptive M suspension", "Harman Kardon sound", "Head-up display"] },
      about: {
        generation: "G20 · seventh generation",
        text: "The G20 3 Series arrived in 2019. The M340i sits between the regular range and the full M3, with the B58 six-cylinder and all-wheel drive.",
        textAr: "ظهر الجيل G20 من الفئة الثالثة عام 2019. وتقع M340i بين الفئة العادية وM3 الكاملة، بمحرك B58 ذي الست أسطوانات ونظام دفع رباعي.",
      },
      engineering: {
        items: [
          { title: "B58 inline-six", titleAr: "محرك B58 سداسي مستقيم", text: "Closed-deck block with the turbo fed by a twin-scroll manifold.", textAr: "كتلة محرك مغلقة وشاحن توربيني ثنائي المجرى." },
          { title: "M Sport differential", titleAr: "ديفرنس M الرياضي", text: "An electronically controlled lock moves torque between the rear wheels.", textAr: "قفل إلكتروني يوزع العزم بين العجلتين الخلفيتين." },
          { title: "50:50 balance", titleAr: "توازن 50:50", text: "Weight is shared almost evenly between the axles.", textAr: "الوزن موزع بالتساوي تقريبًا بين المحورين." },
        ],
      },
      inspection: {
        date: dateStr(-64), inspector: "Sterzo Inspection", mileage: 14200,
        summary: "Documented starting condition before handover.", summaryAr: "الحالة الموثقة قبل التسليم.",
        items: [
          { name: "Body and paint", nameAr: "الهيكل والطلاء", result: "No repaint found", resultAr: "لا يوجد رش" },
          { name: "Tyres", nameAr: "الإطارات", result: "6.0 mm front, 5.5 mm rear", resultAr: "6.0 مم أمامي، 5.5 مم خلفي" },
          { name: "Brakes", nameAr: "الفرامل", result: "Front 10.5 mm, rear 9.8 mm", resultAr: "أمامي 10.5 مم، خلفي 9.8 مم" },
          { name: "Underbody", nameAr: "أسفل السيارة", result: "No leaks seen", resultAr: "لا توجد تسريبات ظاهرة" },
        ],
      },
      diagnostic: {
        date: dateStr(-64), provider: "Sterzo Inspection", tool: "Dealer-level scan",
        summary: "No stored fault codes on the day of the scan.", summaryAr: "لا توجد أكواد أعطال مخزنة يوم الفحص.",
        items: [
          { name: "Stored faults", nameAr: "أعطال مخزنة", result: "0", resultAr: "0" },
          { name: "Battery state of health", nameAr: "حالة البطارية", result: "98%", resultAr: "98%" },
        ],
      },
    },
    sherif.id
  );
  const merc = await vehicle(
    {
      sterzoId: "STZ-000031", vin: "W1KAF4GB5PR123456", make: "Mercedes-Benz", model: "C 200", year: 2023, color: "Obsidian Black", plate: "ن ح 731",
      mileage: 31200, mileageDaysAgo: 12, handoverDaysAgo: 210,
      specs: { Engine: "1.5 L turbo mild hybrid", Power: "204 hp", Transmission: "9-speed automatic", Drivetrain: "Rear-wheel drive" },
      blueprint: { Exterior: "Obsidian Black", Interior: "Black Artico", Packages: ["Avantgarde"] },
    },
    nour.id
  );
  const mini = await vehicle(
    {
      sterzoId: "STZ-000047", vin: "WMWXR3C05N2P65432", make: "MINI", model: "Cooper S", year: 2022, color: "British Racing Green", plate: "ن ح 204",
      mileage: 26900, mileageDaysAgo: 104, handoverDaysAgo: 400,
      specs: { Engine: "2.0 L turbo", Power: "178 hp", Transmission: "7-speed dual clutch" },
    },
    nour.id
  );
  const cayenne = await vehicle(
    {
      sterzoId: "STZ-000052", vin: "WP1AA2AY4MDA54321", make: "Porsche", model: "Cayenne", year: 2021, color: "Crayon", plate: "ك ع 915",
      mileage: 58700, mileageDaysAgo: 20, handoverDaysAgo: 320,
      specs: { Engine: "3.0 L V6 turbo", Power: "340 hp", Transmission: "8-speed Tiptronic S", Drivetrain: "All-wheel drive" },
    },
    karim.id
  );
  await vehicle(
    { sterzoId: "STZ-000064", vin: "WAUZZZFY7N2123456", make: "Audi", model: "Q5 45 TFSI", year: 2022, color: "Navarra Blue", plate: "ل ف 388", mileage: 22400, mileageDaysAgo: 2, handoverDaysAgo: 2 },
    laila.id
  );
  const porsche = await vehicle({
    sterzoId: "STZ-000088", vin: "WP0AA2A92RS200088", make: "Porsche", model: "911 Carrera", year: 2025, color: "GT Silver Metallic",
    mileage: 420, mileageDaysAgo: 15, listingStatus: "AVAILABLE", listPriceEgp: 14_500_000,
  });
  const gwagon = await vehicle({
    sterzoId: "STZ-000091", vin: "W1NYC7HJ6RX654321", make: "Mercedes-Benz", model: "G 63", year: 2024, color: "Manufaktur Olive",
    mileage: 3100, mileageDaysAgo: 9, listingStatus: "RESERVED", listPriceEgp: 21_000_000,
  });

  // The first release pointed at stock photos of other cars.
  await prisma.vehicleMedia.deleteMany({ where: { vehicleId: bmw.id, filePath: { startsWith: "https://" } } });
  const photo = (id: string, name: string, category: string, title: string, titleAr: string, order: number, extra = {}) => ({
    id: `demo_m_${id}`, vehicleId: bmw.id, mediaType: "IMAGE", filePath: file(name), category, title, titleAr, displayOrder: order, ...extra,
  });
  await prisma.vehicleMedia.createMany({
    data: [
      photo("front", "bmw-front.jpg", "EXTERIOR", "Front", "الأمام", 1, { isHero: true }),
      photo("rear", "bmw-rear.jpg", "EXTERIOR", "Rear", "الخلف", 2),
      photo("light", "bmw-headlight.jpg", "EXTERIOR", "Headlight", "المصباح الأمامي", 3),
      photo("int", "bmw-interior.jpg", "INTERIOR", "Driver's view", "مقعد السائق", 4),
      photo("del", "bmw-delivery.jpg", "DELIVERY", "Delivery day", "يوم التسليم", 5),
      photo("insp", "bmw-inspection.jpg", "INSPECTION", "Engine bay", "غرفة المحرك", 6),
      photo("film", "bmw-film.mp4", "FILMS", "Delivery film", "فيلم التسليم", 7, { mediaType: "VIDEO", posterPath: file("bmw-film.jpg") }),
    ],
    skipDuplicates: true,
  });

  await readings(bmw.id, "bmw", [[64, 14200, "INSPECTION"], [34, 16100, "PARTNER"], [6, 18350, "OWNER"]]);
  await readings(merc.id, "merc", [[120, 27800, "OWNER"], [60, 29600, "OWNER"], [12, 31200, "OWNER"]]);
  await readings(mini.id, "mini", [[190, 24100, "OWNER"], [104, 26900, "OWNER"]]);
  await readings(cayenne.id, "cay", [[90, 55900, "PARTNER"], [20, 58700, "OWNER"]]);
  await prisma.mileageReading.createMany({
    data: [{ id: "demo_cay_conflict", vehicleId: cayenne.id, value: 56800, source: "OWNER", status: "CONFLICT", reason: "Lower than the recorded 58700 km", recordedAt: inDays(-1), submittedById: karim.userId }],
    skipDuplicates: true,
  });

  // ----- Warranty Wallet -----

  const cover = (v: string, key: string, type: string, title: string, titleAr: string, provider: string | null, from: number | null, to: number | null, extra = {}) => ({
    vehicleId: v, sourceKey: key, type, title, titleAr, provider,
    startDate: from === null ? null : inDays(from), expiryDate: to === null ? null : inDays(to), isVerified: true, ...extra,
  });
  await prisma.coverageItem.createMany({
    data: [
      cover(bmw.id, `legacy_insurance_${bmw.id}`, "INSURANCE", "Comprehensive insurance", "تأمين شامل", "Demo Insurance Co.", -325, 40, { policyNumber: "POL-204418", documentPath: file("document.pdf") }),
      cover(bmw.id, `legacy_warranty_${bmw.id}`, "MANUFACTURER_WARRANTY", "Manufacturer warranty", "ضمان الشركة المصنعة", "BMW", -580, 515, { expiryMileage: 100000, documentPath: file("document.pdf") }),
      cover(bmw.id, "demo_bmw_license", "VEHICLE_LICENSE", "Vehicle licence", "رخصة السيارة", "Traffic Department", -200, 895),
      cover(bmw.id, "demo_bmw_ppf", "PPF", "Protection film", "فيلم حماية الطلاء", "Nacre Detailing Studio", -50, 1775),
      cover(bmw.id, "demo_bmw_batt", "BATTERY", "Battery warranty", "ضمان البطارية", null, null, null, { isVerified: false }),
      cover(merc.id, "demo_merc_ins", "INSURANCE", "Comprehensive insurance", "تأمين شامل", "Demo Insurance Co.", -360, 5, { policyNumber: "POL-118265" }),
      cover(merc.id, "demo_merc_lic", "VEHICLE_LICENSE", "Vehicle licence", "رخصة السيارة", "Traffic Department", -700, 395),
      cover(mini.id, "demo_mini_lic", "VEHICLE_LICENSE", "Vehicle licence", "رخصة السيارة", "Traffic Department", -300, 795, { needsUpdate: true, isVerified: false }),
      cover(cayenne.id, "demo_cay_ins", "INSURANCE", "Comprehensive insurance", "تأمين شامل", "Demo Insurance Co.", -150, 215),
      cover(cayenne.id, "demo_cay_ceramic", "CERAMIC", "Ceramic coating", "طلاء السيراميك", "Nacre Detailing Studio", -800, -70),
    ],
    skipDuplicates: true,
  });

  // ----- Pulse -----

  // These two are produced from the wallet and the mileage date now.
  await prisma.maintenanceEvent.updateMany({
    where: { vehicleId: bmw.id, title: { in: ["Comprehensive Insurance Renewal", "Quarterly Mileage Check-In"] } },
    data: { status: "DISMISSED" },
  });
  const oil = await prisma.maintenanceEvent.findFirst({ where: { vehicleId: bmw.id, title: "Oil Service" } });
  const oilData = {
    title: "Oil Service", titleAr: "صيانة الزيت", category: "CARE", systemType: "CALENDAR", serviceCategory: "SERVICE_BAY",
    description: "Based on the interval recorded at your last service.", descriptionAr: "بناءً على الموعد المسجل في آخر صيانة.",
    intervalStartMileage: 12000, dueMileage: 20200, dueDate: inDays(29),
  };
  if (oil) await prisma.maintenanceEvent.update({ where: { id: oil.id }, data: oilData });
  else await prisma.maintenanceEvent.create({ data: { id: "demo_e_oil", vehicleId: bmw.id, ...oilData } });
  const event = (id: string, v: string, category: string, title: string, titleAr: string, description: string, descriptionAr: string, extra = {}) => ({
    id: `demo_e_${id}`, vehicleId: v, category, systemType: "CALENDAR", title, titleAr, description, descriptionAr, ...extra,
  });
  await prisma.maintenanceEvent.createMany({
    data: [
      event("bmwtyre", bmw.id, "CARE", "Tyre rotation", "تبديل أماكن الإطارات", "Suggested by your service partner.", "مقترح من مركز الخدمة.", { dueMileage: 24200, intervalStartMileage: 14200, serviceCategory: "SERVICE_BAY" }),
      event("bmwtrip", bmw.id, "OPPORTUNITY", "Road trip coming up?", "مسافر قريبًا؟", "A short readiness check before a long drive.", "فحص سريع قبل الرحلات الطويلة.", { systemType: "PRESERVATION", serviceCategory: "ROAD_READY" }),
      event("mercfluid", merc.id, "ATTENTION", "Brake fluid change", "تغيير زيت الفرامل", "Due by date, two years after the last change.", "مستحق بالتاريخ بعد سنتين من آخر تغيير.", { dueDate: inDays(-3), serviceCategory: "SERVICE_BAY" }),
      event("mercoil", merc.id, "CARE", "Service A", "صيانة A", "Based on the interval recorded at your last service.", "بناءً على الموعد المسجل في آخر صيانة.", { dueMileage: 35000, intervalStartMileage: 25000, serviceCategory: "SERVICE_BAY" }),
      event("caypads", cayenne.id, "CARE", "Front brake pads", "تيل الفرامل الأمامي", "Your partner measured 4 mm at the last visit.", "قاس المركز 4 مم في آخر زيارة.", { dueMileage: 61000, intervalStartMileage: 55900, serviceCategory: "PARTS_DESK" }),
    ],
    skipDuplicates: true,
  });

  // ----- Logbook -----

  await prisma.logbookRecord.updateMany({ where: { vehicleId: bmw.id, recordType: "Initial Inspection" }, data: { sourceType: "STERZO" } });
  const record = (id: string, v: string, c: string, type: string, daysAgo: number, mileage: number, provider: string, sourceType: string, status: string, extra = {}) => ({
    id: `demo_r_${id}`, vehicleId: v, customerId: c, recordType: type, recordDate: inDays(-daysAgo), mileage, providerName: provider,
    sourceType, verificationStatus: status, ...extra,
  });
  await prisma.logbookRecord.createMany({
    data: [
      record("bmwinsp", bmw.id, sherif.id, "Initial Inspection", 64, 14200, "Sterzo Inspection", "STERZO", "VERIFIED", { documentPath: file("document.pdf"), notes: "Baseline documented before handover." }),
      record("bmwppf", bmw.id, sherif.id, "PPF", 50, 14900, "Nacre Detailing Studio", "PARTNER", "VERIFIED", { amountEgp: 48000, documentPath: file("document.pdf"), notes: "Front end and mirrors." }),
      record("bmwcheck", bmw.id, sherif.id, "Second Opinion", 34, 16100, "Bavarian Auto Care", "PARTNER", "VERIFIED", { amountEgp: 1200, documentPath: file("document.pdf"), notes: "Suspension noise checked. Loose trim clip replaced." }),
      record("bmwtyre", bmw.id, sherif.id, "Wheel alignment", 8, 18200, "Alignment centre, Nasr City", "OWNER", "SUBMITTED", { amountEgp: 900 }),
      record("merca", merc.id, nour.id, "Service A", 150, 25000, "Zayed Motor Works", "PARTNER", "VERIFIED", { amountEgp: 7200, documentPath: file("document.pdf") }),
      record("mercbatt", merc.id, nour.id, "Battery replacement", 45, 30100, "Roadside shop", "OWNER", "NEEDS_UPDATE", { amountEgp: 8900, reviewerNotes: "Please attach the invoice or a photo of the warranty card." }),
      record("cayoil", cayenne.id, karim.id, "Routine Service", 90, 55900, "Zayed Motor Works", "PARTNER", "VERIFIED", { amountEgp: 8800, documentPath: file("document.pdf") }),
    ],
    skipDuplicates: true,
  });

  // ----- Bookings -----

  const service = async (routeKey: string) => (await prisma.serviceCatalog.findFirstOrThrow({ where: { routeKey } })).id;
  async function booking(
    id: string, v: string, customerId: string, p: { id: string; branchId: string }, routeKey: string, status: string,
    data: { slotIn?: number; price?: number; daysAgo?: number } & Record<string, unknown> = {}
  ) {
    const bookingId = `demo_b_${id}`;
    if (await prisma.booking.findUnique({ where: { id: bookingId } })) return;
    const { slotIn, price, daysAgo, ...rest } = data;
    const slot =
      slotIn === undefined
        ? null
        : await prisma.bookingSlot.findFirst({
            where: { branchId: p.branchId, status: "AVAILABLE", slotDate: { gte: dateStr(slotIn) }, startTime: { gte: "11:00" } },
            orderBy: [{ slotDate: "asc" }, { startTime: "asc" }],
          });
    const past = daysAgo === undefined ? undefined : inDays(-daysAgo);
    // Looked up before the transaction: on Vercel the client has one connection, held by the transaction.
    const serviceId = await service(routeKey);
    await prisma.$transaction(async (tx) => {
      await tx.booking.create({
        data: {
          id: bookingId, reference: `BK-D${id.toUpperCase()}`, customerId, vehicleId: v, partnerId: p.id, branchId: p.branchId, serviceId, status,
          slotId: slot?.id, mode: price && slot ? "INSTANT" : "REQUEST", priceEgp: price ?? null,
          preferredDate: slot?.slotDate ?? past?.toISOString().slice(0, 10) ?? "", preferredTime: slot?.startTime ?? (past ? "11:00" : ""),
          createdAt: past ?? new Date(now - 3 * 3_600_000), ...rest,
        },
      });
      await tx.bookingStatusHistory.create({ data: { bookingId, newStatus: status, actorId: sherif.userId } });
      if (slot) {
        await tx.bookingSlot.update({ where: { id: slot.id }, data: { reservedCount: { increment: 1 }, ...(slot.reservedCount + 1 >= slot.capacity ? { status: "FULL" } : {}) } });
      }
    });
  }
  await booking("check", bmw.id, sherif.id, bavarian, "SECOND_OPINION", "COMPLETED", { daysAgo: 34, price: 1200, finalAmountEgp: 1200, completedAt: inDays(-34), completionSummary: "Loose trim clip replaced." });
  await booking("wash", bmw.id, sherif.id, nacre, "EXTERIOR_CARE", "CONFIRMED", { slotIn: 3, price: 1600 });
  await booking("spec", bmw.id, sherif.id, zayed, "SPECIALIST", "PROPOSED", { suggestedDate: dateStr(5), suggestedTime: "14:00", suggestedEndTime: "15:30", proposedPriceEgp: 1800, proposalNote: "Cooling system check with a pressure test.", notes: "Coolant level drops slightly between services." });
  await booking("mini", mini.id, nour.id, bavarian, "DEALER_SAFE", "PENDING_PARTNER_CONFIRMATION", { preferredDate: dateStr(6), notes: "Please quote with original filters." });
  await booking("merc", merc.id, nour.id, nacre, "DETAILING", "IN_PROGRESS", { slotIn: 0, price: 3500 });
  await booking("cay", cayenne.id, karim.id, zayed, "ROUTINE", "COMPLETED", { daysAgo: 12, price: 5800, finalAmountEgp: 5800, completedAt: inDays(-12) });

  // ----- Roadside -----

  const tow = { latitude: 29.9602, longitude: 31.2569, addressText: "Road 9, Maadi", destinationLatitude: 30.0444, destinationLongitude: 30.9876, destinationText: "Zayed Motor Works, Sheikh Zayed" };
  await prisma.roadsideRequest.createMany({
    data: [
      { id: "demo_rs_done", reference: "RS-DTOW01", customerId: karim.id, vehicleId: cayenne.id, partnerId: road.id, assistanceType: "SAFE_TOW", ...tow, priceModel: "DISTANCE", priceEgp: 1515, finalAmountEgp: 1515, status: "COMPLETED", acceptedAt: inDays(-13), arrivedAt: inDays(-13), completedAt: inDays(-13), createdAt: inDays(-13) },
      { id: "demo_rs_quote", reference: "RS-DTOW02", customerId: karim.id, vehicleId: cayenne.id, partnerId: delta.id, assistanceType: "SAFE_TOW", ...tow, priceModel: "QUOTE", status: "QUOTE_REQUESTED", notes: "The car starts but the steering is heavy." },
    ],
    skipDuplicates: true,
  });
  await prisma.accidentReport.createMany({
    data: [{ id: "demo_acc", reference: "AC-D00001", customerId: karim.id, vehicleId: cayenne.id, occurredAt: inDays(-14), latitude: tow.latitude, longitude: tow.longitude, addressText: "Road 9, Maadi", notes: "Light contact on the rear bumper at low speed. Nobody was hurt." }],
    skipDuplicates: true,
  });

  // ----- Parts and accessories -----

  await prisma.productRequest.createMany({
    data: [
      { id: "demo_pr_key", reference: "PR-DKEY01", customerId: sherif.id, vehicleId: bmw.id, partnerId: parts.id, productId: "demo_p_key", itemName: "Key Case", status: "QUOTED", quoteEgp: 1450, compatibilityConfirmed: true, responseNote: "Black with gold stitching, ready in two days." },
      { id: "demo_pr_pads", reference: "PR-DPAD01", customerId: karim.id, vehicleId: cayenne.id, partnerId: parts.id, productId: "demo_p_pads", itemName: "Front Brake Pads", wantsInstallation: true },
      { id: "demo_pr_open", reference: "PR-DOPEN1", customerId: nour.id, vehicleId: mini.id, itemName: "Left mirror cover", note: "Chequered roof version if possible." },
    ],
    skipDuplicates: true,
  });

  // ----- Invoices and Owner Privileges -----

  const rules = await prisma.loyaltyRule.findMany({ where: { activeStatus: true } });
  async function invoice(id: string, customerId: string, vehicleId: string, p: { id: string; businessName: string }, category: string, amountEgp: number, daysAgo: number, status: string, extra = {}) {
    const invoiceId = `demo_i_${id}`;
    if (await prisma.invoice.findUnique({ where: { id: invoiceId } })) return;
    await prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          id: invoiceId, customerId, vehicleId, partnerId: p.id, uploadedByUserId: sherif.userId, uploadedByRole: "PARTNER", providerName: p.businessName,
          invoiceNumber: `INV-${id.toUpperCase()}`, invoiceDate: inDays(-daysAgo), amountEgp, serviceCategory: category, filePath: file("document.pdf"),
          fileHash: `demo-${id}`, verificationStatus: status, createdAt: inDays(-daysAgo), ...extra,
        },
      });
      if (status !== "VERIFIED") return;
      const points = pointsFor(rules, created);
      await tx.pointsLedger.create({
        data: { customerId, invoiceId, transactionType: "EARN", points, reference: `PTS-INV-${invoiceId}`, reason: `${p.businessName} · ${created.invoiceNumber}`, createdAt: inDays(-daysAgo + 1) },
      });
      await tx.customer.update({ where: { id: customerId }, data: { pointsBalance: { increment: points }, approvedPoints: { increment: points } } });
    });
  }
  await invoice("1041", sherif.id, bmw.id, nacre, "DETAIL_BAY", 48000, 50, "VERIFIED");
  await invoice("1078", sherif.id, bmw.id, bavarian, "SERVICE_BAY", 1200, 34, "VERIFIED", { bookingId: "demo_b_check" });
  await invoice("1102", sherif.id, bmw.id, parts, "PARTS_DESK", 9800, 7, "PENDING_REVIEW");
  await invoice("2210", nour.id, merc.id, zayed, "SERVICE_BAY", 7200, 150, "VERIFIED");
  await invoice("2298", nour.id, merc.id, nacre, "DETAIL_BAY", 1800, 4, "PENDING_REVIEW");
  await invoice("3307", karim.id, cayenne.id, zayed, "SERVICE_BAY", 5800, 12, "VERIFIED", { bookingId: "demo_b_cay" });
  await invoice("3307B", karim.id, cayenne.id, zayed, "SERVICE_BAY", 5800, 11, "PENDING_REVIEW", { isDuplicateSuspect: true });

  const wash = await prisma.reward.findFirst({ where: { name: "Premium hand wash" } });
  if (wash && !(await prisma.redemption.findUnique({ where: { id: "demo_v_wash" } }))) {
    await prisma.$transaction([
      prisma.redemption.create({ data: { id: "demo_v_wash", customerId: sherif.id, rewardId: wash.id, pointsUsed: wash.pointsRequired, code: "STZ-DEMWASH2", expiresAt: inDays(80) } }),
      prisma.pointsLedger.create({ data: { customerId: sherif.id, redemptionId: "demo_v_wash", transactionType: "REDEEM", points: -wash.pointsRequired, reference: "PTS-RDM-demo_v_wash", reason: wash.name } }),
      prisma.customer.update({ where: { id: sherif.id }, data: { pointsBalance: { decrement: wash.pointsRequired } } }),
    ]);
  }

  // ----- Business and support -----

  await prisma.transactionCase.createMany({
    data: [
      { id: "demo_c_g63", reference: "RES-D00001", type: "RESERVATION", status: "RESERVED", contactName: "Karim Adel", contactPhone: "+201000000103", customerId: karim.id, vehicleId: gwagon.id, amountEgp: 21_000_000, notes: "Deposit received at the showroom. Handover after registration." },
      { id: "demo_c_911", reference: "ENQ-D00001", type: "ENQUIRY", status: "NEW", contactName: "Youssef Samir", contactPhone: "+201000000301", vehicleId: porsche.id, notes: "Asked for a viewing on Saturday." },
      { id: "demo_c_trade", reference: "TRD-D00001", type: "TRADE_IN", status: "IN_REVIEW", contactName: "Nour Hassan", customerId: nour.id, vehicleId: mini.id, vehicleLabel: "MINI Cooper S 2022", amountEgp: 1_650_000 },
      { id: "demo_c_sell", reference: "SEL-D00001", type: "SELL", status: "OFFER", contactName: "Hana Mostafa", contactPhone: "+201000000302", vehicleLabel: "Volvo XC60 2020", amountEgp: 2_350_000 },
    ],
    skipDuplicates: true,
  });
  await prisma.supportRequest.createMany({
    data: [
      { id: "demo_s_rec", reference: "SUP-D00001", type: "RECOVERY", userId: karim.userId, username: "kadel" },
      { id: "demo_s_gen", reference: "SUP-D00002", type: "SUPPORT", userId: nour.userId, username: "nhassan", message: "عايزة أضيف ابني كسائق مصرح له في بيانات السيارة." },
    ],
    skipDuplicates: true,
  });

  const note = (id: string, userId: string, type: string, title: string, titleAr: string, body: string, bodyAr: string, deepLink: string, hoursAgo: number, read = false) => ({
    id: `demo_n_${id}`, userId, type, title, titleAr, body, bodyAr, deepLink, createdAt: new Date(now - hoursAgo * 3_600_000), readAt: read ? new Date() : null,
  });
  await prisma.notification.createMany({
    data: [
      note("s1", sherif.userId, "BOOKING_UPDATED", "Appointment proposed", "تم اقتراح موعد", "Specialist Route at Zayed Motor Works.", "مسار المتخصص لدى زايد موتور وركس.", "/bookings/demo_b_spec", 2),
      note("s2", sherif.userId, "PRODUCT_REQUEST_UPDATED", "Quote received: EGP 1,450", "وصل عرض السعر: 1,450 جنيه", "PR-DKEY01 · Key Case", "PR-DKEY01 · جراب مفتاح", "/product-requests/demo_pr_key", 20),
      note("s3", sherif.userId, "INVOICE_REVIEWED", "Invoice verified · +24 points", "تم اعتماد الفاتورة · +24 نقطة", "Bavarian Auto Care · INV-1078", "بافاريان أوتو كير · INV-1078", "/privileges", 800, true),
      note("p1", (await prisma.partner.findUniqueOrThrow({ where: { id: bavarian.id } })).userId, "BOOKING_UPDATED", "New service request", "طلب خدمة جديد", "BK-DMINI · Dealer-Safe Route · MINI Cooper S", "BK-DMINI · مسار الوكيل الآمن · MINI Cooper S", "/requests?id=demo_b_mini", 3),
    ],
    skipDuplicates: true,
  });

  for (const v of [bmw, merc, mini, cayenne]) await syncPulse(v.id);
  console.log("Demo data added.");
}
