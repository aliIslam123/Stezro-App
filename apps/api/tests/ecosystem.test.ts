import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { pointsFor, type Rule } from "../src/lib/points.js";

/** Runs against a seeded database. Each test builds what it changes, so the suite can run again. */
describe("Sterzo API", () => {
  let app: FastifyInstance;
  const token: Record<string, string> = {};
  const run = Date.now().toString(36);
  let bmwId: string;
  let partnerId: string;
  let branchId: string;
  let ownerUserId: string;

  type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  async function call(who: string | null, method: Method, url: string, payload?: object, headers: Record<string, string> = {}) {
    const res = await app.inject({
      method,
      url: `/api/v1${url}`,
      payload,
      headers: { ...(who ? { authorization: `Bearer ${token[who] ?? who}` } : {}), ...headers },
    });
    return { status: res.statusCode, body: res.json() };
  }
  async function login(username: string, password: string) {
    return call(null, "POST", "/auth/login", { username, password });
  }
  const PDF = Buffer.from("%PDF-1.4 test");
  async function upload(who: string, data = PDF, type = "application/pdf") {
    const boundary = "sterzo";
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="x"\r\nContent-Type: ${type}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/files/upload",
      payload,
      headers: { authorization: `Bearer ${token[who]}`, "content-type": `multipart/form-data; boundary=${boundary}` },
    });
    return { status: res.statusCode, body: res.json() };
  }

  before(async () => {
    app = await buildApp();
    await app.ready();
    for (const [who, username, password] of [
      ["admin", "admin", "SterzoAdmin@2026"],
      ["partner", "bavarian", "SterzoPartner@2026"],
      ["roadside", "roadside", "SterzoPartner@2026"],
      ["owner", "msherif", "SterzoCustomer@2026"],
      ["other", "kadel", "SterzoCustomer@2026"],
    ]) {
      const res = await login(username, password);
      assert.equal(res.status, 200, `${username} can sign in`);
      token[who] = res.body.token;
      if (who === "partner") partnerId = res.body.user.partnerId;
      if (who === "owner") ownerUserId = res.body.user.id;
    }
    bmwId = (await prisma.vehicle.findUniqueOrThrow({ where: { sterzoId: "STZ-000023" } })).id;
    branchId = (await prisma.partnerBranch.findFirstOrThrow({ where: { partnerId } })).id;
  });

  after(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const service = (routeKey: string) => prisma.serviceCatalog.findFirstOrThrow({ where: { routeKey } });
  async function slot(date: string, time: string) {
    const data = { capacity: 1, reservedCount: 0, status: "AVAILABLE" };
    return prisma.bookingSlot.upsert({
      where: { branchId_slotDate_startTime: { branchId, slotDate: date, startTime: time } },
      update: data,
      create: { ...data, partnerId, branchId, slotDate: date, startTime: time, endTime: "23:59" },
    });
  }

  it("keeps one owner's vehicle private from another", async () => {
    for (const path of ["logbook", "pulse", "coverage", "edition"]) {
      const res = await call("other", "GET", `/vehicles/${bmwId}/${path}`);
      assert.equal(res.status, 403);
      assert.equal(res.body.error, "VEHICLE_ACCESS_DENIED");
    }
  });

  it("shows the garage with signed media and no internal fields", async () => {
    const { status, body } = await call("owner", "GET", "/garage");
    assert.equal(status, 200);
    const car = body.vehicles.find((v: { sterzoId: string }) => v.sterzoId === "STZ-000023");
    assert.ok(car.photos.length >= 2);
    assert.match(car.photos[0].url, /^\/api\/v1\/files\/signed\//);
    const photo = await app.inject({ method: "GET", url: car.photos[0].url });
    assert.equal(photo.headers["content-type"], "image/jpeg");
    const film = await app.inject({ method: "GET", url: car.film.url, headers: { range: "bytes=0-99" } });
    assert.equal(film.statusCode, 206);
    assert.equal(film.rawPayload.length, 100);

    const partners = await call("owner", "GET", "/partners");
    assert.equal("commissionPct" in partners.body.items[0], false);
  });

  it("has no public way to claim a vehicle", async () => {
    const res = await call("other", "POST", "/vehicle-activation/qr/verify", { token: "STZ-QR-DEMO2026" });
    assert.equal(res.status, 404);
    assert.equal((await call(null, "GET", "/partners")).status, 401);
  });

  it("gives the last place in a slot to one customer only, at the published price", async () => {
    const { id: serviceId } = await service("ROUTINE");
    const s = await slot("2031-01-15", "10:00");
    const body = { vehicleId: bmwId, partnerId, branchId, serviceId, slotId: s.id };
    const wrongPrice = await call("owner", "POST", "/bookings", { ...body, expectedPriceEgp: 1 });
    assert.equal(wrongPrice.body.error, "PRICE_CHANGED");

    const results = await Promise.all([call("owner", "POST", "/bookings", body), call("owner", "POST", "/bookings", body)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const won = results.find((r) => r.status === 201)!.body;
    assert.equal(won.status, "CONFIRMED");

    assert.equal((await call("roadside", "PATCH", `/bookings/${won.id}/status`, { status: "CHECKED_IN" })).status, 403);
    assert.equal((await call("owner", "PATCH", `/bookings/${won.id}/status`, { status: "CANCELLED" })).status, 200);
    const freed = await prisma.bookingSlot.findUniqueOrThrow({ where: { id: s.id } });
    assert.deepEqual([freed.reservedCount, freed.status], [0, "AVAILABLE"]);
  });

  it("takes a quote request to completion and updates logbook, invoice, wallet and Pulse", async () => {
    const { id: serviceId } = await service("SPECIALIST");
    const created = await call("owner", "POST", "/bookings", { vehicleId: bmwId, partnerId, branchId, serviceId, notes: run });
    assert.equal(created.body.status, "PENDING_PARTNER_CONFIRMATION");
    const id = created.body.id;
    assert.equal((await call("partner", "PATCH", `/bookings/${id}/status`, { status: "CONFIRMED" })).body.error, "PROPOSAL_REQUIRED");
    await call("partner", "POST", `/bookings/${id}/propose`, { date: "2031-02-03", startTime: "12:00", priceEgp: 4000 });
    const accepted = await call("owner", "POST", `/bookings/${id}/proposal/accept`);
    assert.deepEqual([accepted.body.status, accepted.body.priceEgp], ["CONFIRMED", 4000]);

    await call("partner", "PATCH", `/bookings/${id}/status`, { status: "IN_PROGRESS" });
    const over = await call("partner", "POST", `/bookings/${id}/complete`, { finalAmountEgp: 5000 });
    assert.equal(over.body.error, "PRICE_NEEDS_APPROVAL");
    await call("partner", "POST", `/bookings/${id}/work-quotes`, { reason: "Extra hose", additionalEgp: 700 });
    const quoted = await call("partner", "POST", `/bookings/${id}/work-quotes`, { reason: "Extra hose and clamp", additionalEgp: 1000 });
    const [current, old] = quoted.body.workQuotes;
    assert.deepEqual([current.version, old.status], [2, "SUPERSEDED"]);
    const answer = (who: string, quoteId: string, body: object) => call(who, "POST", `/bookings/${id}/work-quotes/${quoteId}/respond`, body);
    assert.equal((await answer("owner", old.id, { approve: true })).status, 409, "a replaced version cannot be approved");
    assert.equal((await answer("other", current.id, { approve: true })).status, 403);
    assert.equal((await answer("admin", current.id, { approve: true })).body.error, "NOTE_REQUIRED");
    assert.equal((await answer("owner", current.id, { approve: true })).body.priceEgp, 5000);

    const { mileage } = await prisma.vehicle.findUniqueOrThrow({ where: { id: bmwId } });
    const invoicePath = (await upload("partner")).body.filePath;
    const payload = {
      finalAmountEgp: 5000, mileage: mileage + 10, summary: "Done", invoiceNumber: `T-${run}`, invoicePath,
      warranty: { type: "OTHER", title: `Hose ${run}`, months: 12 }, nextServiceKm: 10000,
    };
    const done = await Promise.all([1, 2].map(() => call("partner", "POST", `/bookings/${id}/complete`, payload)));
    assert.equal(done.filter((r) => r.status === 200).length, 1, "completes once");

    const logbook = await call("owner", "GET", `/vehicles/${bmwId}/logbook`);
    assert.ok(logbook.body.records.some((r: { id: string; state: string }) => r.id === `rec_booking:${id}` && r.state === "SUBMITTED"));
    assert.equal(logbook.body.vehicle.mileage, mileage + 10);
    assert.equal(await prisma.invoice.count({ where: { bookingId: id } }), 1);
    const wallet = await call("owner", "GET", `/vehicles/${bmwId}/coverage`);
    assert.ok(wallet.body.items.some((c: { title: string; state: string }) => c.title === `Hose ${run}` && c.state === "ACTIVE"));
    const next = await prisma.maintenanceEvent.findUniqueOrThrow({ where: { id: `next_booking:${id}` } });
    assert.equal(next.dueMileage, mileage + 10 + 10000);
  });

  it("keeps the accepted mileage when a lower reading arrives", async () => {
    const before = (await prisma.vehicle.findUniqueOrThrow({ where: { id: bmwId } })).mileage;
    const res = await call("owner", "POST", `/vehicles/${bmwId}/mileage`, { mileage: before - 500 });
    assert.equal(res.body.status, "CONFLICT");
    assert.equal(res.body.mileage, before);
    const reading = await prisma.mileageReading.findFirstOrThrow({ where: { vehicleId: bmwId, status: "CONFLICT" }, orderBy: { recordedAt: "desc" } });
    assert.equal((await call("owner", "POST", `/admin/mileage/${reading.id}/review`, { decision: "ACCEPT" })).status, 403);
    assert.equal((await call("admin", "POST", `/admin/mileage/${reading.id}/review`, { decision: "REJECT" })).status, 200);
  });

  it("credits points once, only after admin approval, and lets a partner use a voucher once", async () => {
    await prisma.appSetting.update({ where: { key: "privilegesEnabled" }, data: { value: "true" } });
    const filePath = (await upload("owner")).body.filePath;
    const invoice = {
      vehicleId: bmwId, providerName: "Bavarian Auto Care", invoiceNumber: `INV-${run}`, invoiceDate: "2026-12-09",
      amountEgp: 100000, serviceCategory: "SERVICE_BAY",
    };
    assert.equal((await call("owner", "POST", "/invoices", { ...invoice, filePath: "private/u_someone/x.pdf" })).body.error, "INVALID_FILE");
    const created = await call("owner", "POST", "/invoices", { ...invoice, filePath });
    assert.equal(created.status, 201);
    const url = `/invoices/${created.body.id}/review`;
    assert.equal((await call("partner", "POST", url, { decision: "VERIFIED" })).status, 403);
    const start = (await call("owner", "GET", "/loyalty/summary")).body.pointsBalance;
    const reviews = await Promise.all([1, 2].map(() => call("admin", "POST", url, { decision: "VERIFIED" })));
    assert.deepEqual(reviews.map((r) => r.status).sort(), [200, 409]);
    assert.equal(reviews.find((r) => r.status === 200)!.body.points, 2000, "2 per 100 plus bonus, capped at 2,000");

    const reward = (await call("owner", "GET", "/rewards")).body.items.find((r: { pointsRequired: number }) => r.pointsRequired === 500);
    const voucher = await call("owner", "POST", `/rewards/${reward.id}/redeem`);
    assert.equal(voucher.status, 201);
    assert.equal((await call("owner", "GET", "/loyalty/summary")).body.pointsBalance, start + 1500);
    assert.equal((await call("partner", "POST", "/partner/vouchers/check", { code: voucher.body.code })).body.valueEgp, 500);
    assert.equal((await call("partner", "POST", "/partner/vouchers/use", { code: voucher.body.code })).status, 200);
    assert.equal((await call("partner", "POST", "/partner/vouchers/use", { code: voucher.body.code })).status, 404);
    await prisma.appSetting.update({ where: { key: "privilegesEnabled" }, data: { value: "false" } });
  });

  it("computes points from the rules", () => {
    const rule = (r: Partial<Rule>) => ({ activeStatus: true, minInvoiceAmount: 0, multiplier: 1, bonusPoints: 0, maxPoints: null, partnerId: null, ...r }) as Rule;
    const rules = [
      rule({ ruleType: "BASE_RATE", pointsPer100Egp: 2, maxPoints: 2000 }),
      rule({ ruleType: "CATEGORY_MULTIPLIER", serviceCategory: "DETAIL_BAY", multiplier: 1.5 }),
      rule({ ruleType: "THRESHOLD_BONUS", minInvoiceAmount: 20000, bonusPoints: 100 }),
    ];
    const points = (amountEgp: number, serviceCategory: string) => pointsFor(rules, { amountEgp, serviceCategory, partnerId: null });
    assert.equal(points(6500, "SERVICE_BAY"), 130);
    assert.equal(points(1800, "DETAIL_BAY"), 54);
    assert.equal(points(20000, "SERVICE_BAY"), 500);
    assert.equal(points(500000, "SERVICE_BAY"), 2000);
  });

  it("keeps points off everywhere: no earning, no redeeming, no vouchers", async () => {
    assert.equal((await call("owner", "GET", "/loyalty/summary")).body.error, "PRIVILEGES_DISABLED");
    assert.equal((await call("partner", "POST", "/partner/vouchers/check", { code: "STZ-X" })).body.error, "PRIVILEGES_DISABLED");
    const garage = (await call("owner", "GET", "/garage")).body;
    assert.deepEqual([garage.privilegesEnabled, garage.pointsBalance], [false, undefined]);
    const filePath = (await upload("owner")).body.filePath;
    const created = await call("owner", "POST", "/invoices", {
      vehicleId: bmwId, providerName: "Any", invoiceNumber: `OFF-${run}`, invoiceDate: "2026-12-10", amountEgp: 3000, serviceCategory: "SERVICE_BAY", filePath,
    });
    assert.equal((await call("admin", "POST", `/invoices/${created.body.id}/review`, { decision: "VERIFIED" })).status, 200);
    assert.equal(await prisma.pointsLedger.count({ where: { invoiceId: created.body.id } }), 0);
  });

  it("runs a roadside job through the driver link", async () => {
    const road = await prisma.partner.findFirstOrThrow({ where: { user: { username: "roadside" } } });
    await prisma.roadsideRequest.updateMany({ where: { vehicleId: bmwId, status: { notIn: ["COMPLETED", "CANCELLED", "REJECTED"] } }, data: { status: "CANCELLED" } });
    const trip = { lat: 30.0131, lng: 31.4289, destLat: 29.9942, destLng: 31.4125 };
    const providers = await call("owner", "GET", `/roadside/providers?vehicleId=${bmwId}&type=SAFE_TOW&lat=${trip.lat}&lng=${trip.lng}&destLat=${trip.destLat}&destLng=${trip.destLng}`);
    const offer = providers.body.items.find((p: { partnerId: string }) => p.partnerId === road.id);
    assert.equal(offer.priceEgp, 900, "inside the included distance");

    const body = { vehicleId: bmwId, partnerId: road.id, assistanceType: "SAFE_TOW", latitude: trip.lat, longitude: trip.lng };
    assert.equal((await call("owner", "POST", "/roadside", body)).body.error, "DESTINATION_REQUIRED");
    const full = { ...body, destinationLatitude: trip.destLat, destinationLongitude: trip.destLng, expectedPriceEgp: 900 };
    const { id } = (await call("owner", "POST", "/roadside", full)).body;
    assert.equal((await call("owner", "POST", "/roadside", full)).body.error, "REQUEST_ALREADY_OPEN");

    assert.equal((await call("partner", "POST", `/roadside/${id}/accept`)).status, 403);
    await call("roadside", "POST", `/roadside/${id}/accept`, { etaMinutes: 20 });
    const driver = { driverName: "Test Driver", driverPhone: "+201000000999" };
    const first = (await call("roadside", "POST", `/roadside/${id}/assign`, driver)).body.driverToken;
    const second = (await call("roadside", "POST", `/roadside/${id}/assign`, driver)).body.driverToken;
    const job = (t: string, method: Method, url: string, payload?: object) => call(null, method, url, payload, { "x-job-token": t });
    assert.equal((await job(first, "GET", "/driver/job")).status, 404, "a new link replaces the old one");
    assert.equal((await job(second, "GET", "/driver/job")).body.status, "ASSIGNED");
    assert.equal((await job(second, "POST", "/driver/job/status", { status: "ARRIVED" })).status, 400);
    await job(second, "POST", "/driver/job/status", { status: "ON_THE_WAY" });
    await job(second, "POST", "/driver/job/location", { latitude: 30.01, longitude: 31.42 });
    assert.equal((await call("owner", "GET", `/roadside/${id}`)).body.driverLocation.latitude, 30.01);
    await job(second, "POST", "/driver/job/status", { status: "ARRIVED" });
    await job(second, "POST", "/driver/job/status", { status: "COMPLETED" });
    assert.equal((await job(second, "GET", "/driver/job")).status, 404, "the link ends with the job");
    assert.equal((await call("owner", "GET", `/roadside/${id}`)).body.status, "COMPLETED");
    assert.equal((await call("roadside", "GET", `/roadside/${id}`)).body.latitude, null);
  });

  it("routes an open part request and needs compatibility confirmed before a quote", async () => {
    const created = await call("owner", "POST", "/product-requests", { vehicleId: bmwId, itemName: `Part ${run}` });
    const { id } = created.body;
    assert.equal((await call("partner", "GET", `/product-requests/${id}`)).status, 403);
    await call("admin", "POST", `/admin/product-requests/${id}/assign`, { partnerId });
    const seen = await call("partner", "GET", `/product-requests/${id}`);
    assert.equal(seen.body.vehicle.vin.length, 17);
    assert.equal((await call("partner", "POST", `/product-requests/${id}/quote`, { quoteEgp: 700 })).status, 400);
    await call("partner", "POST", `/product-requests/${id}/quote`, { quoteEgp: 700, compatibilityConfirmed: true });
    assert.equal((await call("owner", "PATCH", `/product-requests/${id}/status`, { status: "ACCEPTED" })).body.status, "ACCEPTED");
    await call("partner", "PATCH", `/product-requests/${id}/status`, { status: "COMPLETED" });
    assert.equal((await call("partner", "GET", `/product-requests/${id}`)).body.vehicle.vin, undefined);
  });

  it("issues accounts with a temporary password that only opens the change-password step", async () => {
    const username = `owner.${run}`;
    const created = await call("admin", "POST", "/admin/customers", { name: "Issued Owner", username, password: "TempPass#1" });
    assert.equal(created.body.mustChangePassword, true);
    const first = await login(username.toUpperCase(), "TempPass#1");
    assert.equal(first.body.mustChangePassword, true);
    assert.equal((await call(first.body.token, "GET", "/garage")).status, 403);

    const wrong = await call(first.body.token, "POST", "/auth/change-password", { currentPassword: "nope", newPassword: "MyNewPass#2026" });
    assert.equal(wrong.status, 400);
    const changed = await call(first.body.token, "POST", "/auth/change-password", { currentPassword: "TempPass#1", newPassword: "MyNewPass#2026" });
    assert.equal(changed.status, 200);
    assert.equal((await call(first.body.token, "GET", "/auth/me")).status, 401, "the old session ends");
    assert.equal((await call(changed.body.token, "GET", "/garage")).status, 200);
    assert.equal((await login(username, "TempPass#1")).status, 401);

    await call("admin", "PATCH", `/admin/users/${created.body.id}`, { status: "SUSPENDED" });
    assert.equal((await call(changed.body.token, "GET", "/garage")).status, 401);
    assert.equal((await call("owner", "POST", "/admin/customers", { name: "No", username: "nobody1", password: "TempPass#1" })).status, 403);
  });

  it("locks an account after repeated wrong passwords and gives a neutral recovery answer", async () => {
    const username = `lock.${run}`;
    await call("admin", "POST", "/admin/customers", { name: "Locked Owner", username, password: "TempPass#1" });
    for (let i = 0; i < 6; i++) assert.equal((await login(username, "wrong")).status, 401);
    assert.equal((await login(username, "TempPass#1")).status, 429);
    const known = await call(null, "POST", "/auth/recovery", { username });
    const unknown = await call(null, "POST", "/auth/recovery", { username: "does.not.exist" });
    assert.deepEqual(known, unknown);
  });

  it("starts ownership at handover and moves the car off the market", async () => {
    const n = Date.now() % 1_000_000;
    const sterzoId = `STZ-${String(n).padStart(6, "0")}`;
    const vin = `WBATEST0000${String(n).padStart(6, "0")}`;
    const car = await call("admin", "POST", "/admin/vehicles", { sterzoId, vin, make: "BMW", model: "X5", year: 2025, listingStatus: "AVAILABLE" });
    assert.equal(car.status, 201, JSON.stringify(car.body));
    const owner = await call("admin", "POST", "/admin/customers", { name: "New Owner", username: `new.${run}`, password: "TempPass#1" });
    const deal = await call("admin", "POST", "/admin/cases", { type: "PURCHASE", contactName: "New Owner", vehicleId: car.body.id, customerId: owner.body.customerId });
    assert.equal((await call("admin", "POST", `/admin/cases/${deal.body.id}/handover`)).status, 200);
    assert.equal((await call("admin", "POST", `/admin/cases/${deal.body.id}/handover`)).status, 409);
    const detail = await call("admin", "GET", `/admin/vehicles/${car.body.id}`);
    assert.equal(detail.body.listingStatus, "SOLD");
    assert.equal(detail.body.ownerships[0].customerId, owner.body.customerId);
  });

  it("refuses a file that is not what it claims to be", async () => {
    const res = await upload("owner", Buffer.from("<script>alert(1)</script>"), "image/png");
    assert.equal(res.body.error, "INVALID_FILE");
  });

  it("answers every admin and partner page", async () => {
    for (const url of [
      "overview", "customers", "support", "vehicles", "logbook", "pulse", "articles", "partners", "cases", "settings",
      "reconciliation?month=2026-12", "notifications", "schedule", "rules", "feedback", "staff", "audit-logs",
    ]) {
      assert.equal((await call("admin", "GET", `/admin/${url}`)).status, 200, url);
      assert.equal((await call("partner", "GET", `/admin/${url}`)).status, 403, url);
    }
    for (const url of ["overview", "profile", "services", `availability?branchId=${branchId}`, "products"]) {
      assert.equal((await call("partner", "GET", `/partner/${url}`)).status, 200, url);
      assert.equal((await call("owner", "GET", `/partner/${url}`)).status, 403, url);
    }
    assert.ok(ownerUserId);
  });
});
