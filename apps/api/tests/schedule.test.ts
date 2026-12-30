import crypto from "node:crypto";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createNotification } from "../src/lib/audit.js";
import { prisma } from "../src/lib/prisma.js";
import { localStamp, occurrenceDate, toUtc } from "../src/lib/clock.js";
import { DAY, syncPulse } from "../src/lib/ownership.js";
import { dispatch, isQuiet, syncBookingReminders, tick } from "../src/lib/schedule.js";
import { generateSlots } from "../src/lib/slots.js";

/** The calendar, Pulse and notification checks C01–C12, run on a clock the test controls. */
describe("Calendar, Pulse and notifications", () => {
  let app: FastifyInstance;
  const run = Date.now().toString(36);
  const token: Record<string, string> = {};
  let me: { userId: string; customerId: string };
  let vehicleId: string;
  let partnerId: string;
  let branchId: string;

  async function call(who: string, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object) {
    const res = await app.inject({ method, url: `/api/v1${url}`, payload, headers: { authorization: `Bearer ${token[who]}` } });
    return { status: res.statusCode, body: res.json() };
  }
  const newCar = (make: string) => {
    const n = String(Math.floor(Math.random() * 1e9)).padStart(9, "0");
    return prisma.vehicle.create({ data: { sterzoId: `T-${n}`, vin: `TESTVIN0${n}`, make, model: "Test", year: 2024, mileage: 20_000, mileageUpdatedAt: new Date(), status: "ACTIVE" } });
  };
  const own = (v: string, c: string) => prisma.vehicleOwnership.create({ data: { vehicleId: v, customerId: c } });
  const inbox = (userId = me.userId) => prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  const jobs = (sourceId: string) => prisma.scheduledNotification.findMany({ where: { sourceId }, orderBy: { sendAt: "asc" } });

  before(async () => {
    app = await buildApp();
    await app.ready();
    for (const [who, username, password] of [["admin", "admin", "SterzoAdmin@2026"], ["partner", "bavarian", "SterzoPartner@2026"], ["other", "kadel", "SterzoCustomer@2026"]]) {
      const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { username, password } });
      token[who] = res.json().token;
    }
    const username = `sched.${run}`;
    await call("admin", "POST", "/admin/customers", { name: "Schedule Owner", username, password: "TempPass#1" });
    await prisma.user.update({ where: { username }, data: { mustChangePassword: false } });
    const login = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { username, password: "TempPass#1" } })).json();
    token.me = login.token;
    const customer = await prisma.customer.findFirstOrThrow({ where: { user: { username } } });
    me = { userId: customer.userId, customerId: customer.id };
    vehicleId = (await newCar("BMW")).id;
    await own(vehicleId, me.customerId);
    const partner = await prisma.partner.findFirstOrThrow({ where: { user: { username: "bavarian" } }, include: { branches: true } });
    partnerId = partner.id;
    branchId = partner.branches[0].id;
  });
  after(async () => {
    await prisma.maintenanceRule.updateMany({ where: { source: `test ${run}` }, data: { status: "RETIRED" } });
    await app.close();
    await prisma.$disconnect();
  });

  it("keeps Cairo wall-clock times through the summer-time change (C04)", () => {
    assert.equal(toUtc("2026-01-10", "10:00").toISOString(), "2026-01-10T08:00:00.000Z");
    assert.equal(toUtc("2026-07-10", "10:00").toISOString(), "2026-07-10T07:00:00.000Z");
    // Clocks jump from 00:00 to 01:00 on the last Friday of April.
    assert.equal(localStamp(toUtc("2026-04-24", "00:30")), "2026-04-24T01:30");
    for (const day of ["2026-10-29", "2026-10-30", "2026-04-23", "2026-04-24"]) assert.equal(localStamp(toUtc(day, "09:00")), `${day}T09:00`);
    assert.deepEqual([1, 2, 3].map((n) => occurrenceDate("2027-01-31", "MONTHLY", n)), ["2027-02-28", "2027-03-31", "2027-04-30"]);
    assert.equal(isQuiet("22:00", "08:00", toUtc("2026-12-30", "23:30")), true);
    assert.equal(isQuiet("22:00", "08:00", toUtc("2026-12-30", "08:00")), false);
  });

  it("reminds about a confirmed booking once, and follows the appointment when it moves (C01, C02, C03, C05)", async () => {
    const { id: serviceId } = await prisma.serviceCatalog.findFirstOrThrow({ where: { routeKey: "SPECIALIST" } });
    const { id } = (await call("me", "POST", "/bookings", { vehicleId, partnerId, branchId, serviceId })).body;
    assert.equal((await jobs(id)).length, 0, "a request has no reminder");
    const day = (n: number) => localStamp(new Date(Date.now() + n * DAY)).slice(0, 10);
    await call("partner", "POST", `/bookings/${id}/propose`, { date: day(20), startTime: "12:00", priceEgp: 900 });
    assert.equal((await jobs(id)).length, 0, "a proposal has no reminder");
    const accepted = await call("me", "POST", `/bookings/${id}/proposal/accept`);
    assert.equal(accepted.body.startsAt, toUtc(day(20), "12:00").toISOString());
    assert.ok((await inbox()).some((n) => n.referenceId === id && n.title.toLowerCase().includes("confirmed")), "confirmation arrives at once");

    const first = await jobs(id);
    const start = toUtc(day(20), "12:00").getTime();
    assert.deepEqual(first.map((j) => (start - j.sendAt.getTime()) / 3_600_000), [24, 2]);

    // The partner moves it: the old reminders are cancelled and cannot be sent.
    await call("partner", "POST", `/bookings/${id}/propose`, { date: day(22), startTime: "15:00", priceEgp: 99_999 });
    assert.ok((await jobs(id)).every((j) => j.status === "CANCELLED"));
    const moved = await call("me", "POST", `/bookings/${id}/proposal/accept`);
    assert.equal(moved.body.priceEgp, 900, "moving the time does not change the accepted price");
    const second = (await jobs(id)).filter((j) => j.status === "QUEUED");
    assert.equal(second.length, 2);

    const at = new Date(second[0].sendAt.getTime() + 60_000);
    await Promise.all([dispatch(second[0], at), dispatch(second[0], at)]);
    await dispatch((await jobs(id)).find((j) => j.id === second[0].id)!, at);
    assert.equal((await inbox()).filter((n) => n.type === "BOOKING_REMINDER" && n.referenceId === id).length, 1, "sent once");

    await syncBookingReminders(id, new Date(at.getTime() + DAY - 3_600_000));
    assert.equal((await jobs(id)).filter((j) => j.status === "QUEUED").length, 0, "a lead time in the past is not sent late");

    await call("me", "PATCH", `/bookings/${id}/status`, { status: "CANCELLED" });
    assert.equal((await jobs(id)).filter((j) => j.status === "QUEUED").length, 0);
  });

  it("runs personal reminders: repeat, snooze, done, edit, cancel (C06)", async () => {
    const date = localStamp(new Date(Date.now() + 3 * DAY)).slice(0, 10);
    const make = (body: object) => call("me", "POST", `/vehicles/${vehicleId}/reminders`, { title: "Tyre pressure", date, time: "09:00", leadMinutes: 60, ...body });
    assert.equal((await make({ date: "2020-01-01" })).body.error, "PAST_DATE");
    const key = `rem-${run}-key`;
    const { body: r } = await make({ recurrence: "WEEKLY", idempotencyKey: key });
    assert.equal((await make({ recurrence: "WEEKLY", idempotencyKey: key })).body.id, r.id, "a repeated tap makes one reminder");
    assert.equal((await call("other", "GET", `/reminders/${r.id}`)).status, 404);

    const [job] = await jobs(r.id);
    await dispatch(job, job.sendAt);
    let queued = (await jobs(r.id)).filter((j) => j.status === "QUEUED");
    assert.equal(queued.length, 1);
    assert.equal(Math.round((queued[0].sendAt.getTime() - job.sendAt.getTime()) / DAY), 7, "the next week is queued");

    await call("me", "POST", `/reminders/${r.id}/snooze`, { minutes: 30 });
    assert.equal((await jobs(r.id)).filter((j) => j.status === "QUEUED").length, 2);
    const done = await call("me", "POST", `/reminders/${r.id}/done`);
    assert.equal(done.body.status, "ACTIVE");
    assert.equal(Math.round((Date.parse(done.body.dueAt) - Date.parse(r.dueAt)) / DAY), 7);

    await call("me", "PATCH", `/reminders/${r.id}`, { title: "Tyres", date, time: "10:00", leadMinutes: 0, recurrence: "NONE" });
    queued = (await jobs(r.id)).filter((j) => j.status === "QUEUED");
    assert.deepEqual(queued.map((j) => j.sendAt.toISOString()), [toUtc(date, "10:00").toISOString()]);
    await call("me", "POST", `/reminders/${r.id}/cancel`);
    assert.equal((await jobs(r.id)).filter((j) => j.status === "QUEUED").length, 0);
  });

  it("counts maintenance only from a verified service, by distance or date, whichever comes first (C07, C08, C09)", async () => {
    const car = await newCar(`Rule${run}`);
    await own(car.id, me.customerId);
    const rule = { title: "Test oil", make: car.make, serviceKey: "ROUTINE", intervalKm: 10_000, intervalMonths: 12, noticeKm: 500, noticeDays: 14, source: `test ${run}` };
    const { id: ruleId } = (await call("admin", "POST", "/admin/rules", rule)).body;
    const open = () => prisma.maintenanceEvent.findMany({ where: { vehicleId: car.id, ruleId, status: { in: ["UPCOMING", "ACTION_REQUIRED"] } } });
    await syncPulse(car.id);
    assert.equal((await open()).length, 0, "a draft rule does nothing");
    assert.equal((await call("admin", "POST", `/admin/rules/${ruleId}/status`, { status: "APPROVED" })).status, 200);
    assert.equal((await open()).length, 0, "no verified service, no invented date");
    assert.equal((await prisma.maintenanceEvent.findUniqueOrThrow({ where: { id: `info_${car.id}` } })).status, "UPCOMING");

    const record = await prisma.logbookRecord.create({
      data: { vehicleId: car.id, customerId: me.customerId, recordType: "Routine Service", serviceKey: "ROUTINE", recordDate: new Date(Date.now() - 30 * DAY), mileage: 12_000, providerName: "x", sourceType: "OWNER", verificationStatus: "SUBMITTED" },
    });
    await syncPulse(car.id);
    assert.equal((await open()).length, 0, "an unverified record does not count");
    await call("admin", "PATCH", `/admin/logbook/${record.id}/review`, { verificationStatus: "VERIFIED" });
    const [event] = await open();
    assert.deepEqual([event.dueMileage, event.status], [22_000, "UPCOMING"]);

    // 499 km left: inside the 500 km notice although the date is far away.
    await prisma.vehicle.update({ where: { id: car.id }, data: { mileage: 21_501 } });
    await Promise.all([syncPulse(car.id), syncPulse(car.id)]);
    assert.equal((await open())[0].status, "ACTION_REQUIRED");
    const alerts = async () => (await inbox()).filter((n) => n.referenceId === event.id);
    assert.equal((await alerts()).length, 1, "one alert, however often it is calculated");

    // Reading the alert is not doing the job.
    await call("me", "PATCH", `/notifications/${(await alerts())[0].id}/read`);
    const list = (await call("me", "GET", "/notifications")).body.items;
    assert.equal(list.find((n: { referenceId: string }) => n.referenceId === event.id).needsAction, true);

    // The next verified service closes it and starts a new cycle.
    await prisma.logbookRecord.create({
      data: { vehicleId: car.id, customerId: me.customerId, recordType: "Routine Service", serviceKey: "ROUTINE", recordDate: new Date(), mileage: 21_600, providerName: "x", sourceType: "PARTNER", verificationStatus: "VERIFIED" },
    });
    await syncPulse(car.id);
    assert.equal((await prisma.maintenanceEvent.findUniqueOrThrow({ where: { id: event.id } })).status, "COMPLETED");
    assert.equal((await open())[0].dueMileage, 31_600);
    assert.ok((await alerts())[0].resolvedAt);
    const pulse = (await call("me", "GET", `/vehicles/${car.id}/pulse`)).body;
    const times = pulse.calendar.map((i: { at: string }) => i.at);
    assert.deepEqual(times, [...times].sort(), "the calendar is in date order");
  });

  it("ends the old owner's reminders when the vehicle changes hands (C10)", async () => {
    const car = await newCar(`Move${run}`);
    await own(car.id, me.customerId);
    const date = localStamp(new Date(Date.now() + 5 * DAY)).slice(0, 10);
    const r = (await call("me", "POST", `/vehicles/${car.id}/reminders`, { title: "Private note", date, time: "09:00" })).body;
    const next = await prisma.customer.findFirstOrThrow({ where: { user: { username: "kadel" } } });
    assert.equal((await call("admin", "POST", `/admin/vehicles/${car.id}/ownership`, { customerId: next.id })).status, 201);
    assert.ok((await jobs(r.id)).every((j) => j.status === "CANCELLED"));
    assert.equal((await call("me", "GET", `/reminders/${r.id}`)).status, 404);
    const pulse = (await call("other", "GET", `/vehicles/${car.id}/pulse`)).body;
    assert.equal(pulse.calendar.some((i: { kind: string }) => i.kind === "PERSONAL"), false);
    const garage = (await call("other", "GET", "/garage")).body.vehicles.find((v: { id: string }) => v.id === car.id);
    assert.ok(!garage.firstChapterEndsAt && !garage.firstChapter?.endsAt, "the First Chapter needs a real handover");
    await prisma.vehicleOwnership.updateMany({ where: { vehicleId: car.id }, data: { ownershipStatus: "TRANSFERRED" } });
  });

  it("schedules, cancels, retries and orders messages (C11, C12)", async () => {
    const message = { audience: "ONE", userId: me.userId, title: `Hello ${run}`, body: "A test message" };
    assert.equal((await call("admin", "POST", "/admin/notifications/preview", message)).body.count, 1);
    const sent = await call("admin", "POST", "/admin/notifications", message);
    assert.deepEqual([sent.body.status, sent.body.recipients], ["SENT", 1]);
    const later = (await call("admin", "POST", "/admin/notifications", { ...message, title: `Later ${run}`, sendAt: new Date(Date.now() + DAY) })).body;
    assert.equal(later.status, "QUEUED");
    assert.equal((await call("admin", "POST", `/admin/schedule/${later.id}/cancel`)).status, 200);
    await tick(new Date(Date.now() + 2 * DAY));
    assert.equal((await inbox()).some((n) => n.title === `Later ${run}`), false, "a cancelled message is never sent");

    // A job that breaks is retried and then shown as failed, not lost.
    const broken = await prisma.scheduledNotification.create({ data: { source: "MESSAGE", sourceId: `bad-${run}`, dedupeKey: `bad-${run}`, sendAt: new Date(), payload: "not json" } });
    let state = "";
    for (let i = 0; i < 5; i++) state = await dispatch(await prisma.scheduledNotification.findUniqueOrThrow({ where: { id: broken.id } }));
    assert.equal(state, "FAILED");
    await prisma.scheduledNotification.update({ where: { id: broken.id }, data: { status: "CANCELLED", payload: "{}" } });

    const { items } = (await call("me", "GET", "/notifications")).body as { items: Array<{ needsAction: boolean; createdAt: string }> };
    const firstDone = items.findIndex((n) => !n.needsAction);
    assert.ok(items.slice(firstDone).every((n) => !n.needsAction), "open tasks come first");
    const rest = items.slice(firstDone).map((n) => n.createdAt);
    assert.deepEqual(rest, [...rest].sort().reverse());

    const alerts = (await call("me", "POST", "/notifications/alerts")).body.items;
    const again = (await call("me", "POST", "/notifications/alerts")).body.items;
    assert.equal(alerts.some((a: { id: string }) => again.some((b: { id: string }) => b.id === a.id)), false, "a phone alert is handed over once");
  });

  it("pushes a new message to the phone at once, in its language, and only while that session lives", async () => {
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
      project_id: "test-project",
      client_email: "push@test-project",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    });
    const realFetch = globalThis.fetch;
    let answer = () => new Response("{}");
    const pushed: { token: string; notification: { title: string }; data: { id: string; deepLink?: string } }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
      pushed.push(JSON.parse(String(init.body)).message);
      return answer();
    }) as typeof fetch;
    const phone = `phone-token-${run}`;
    const link = () => call("me", "POST", "/auth/device-token", { token: phone, platform: "android", locale: "ar" });
    // Urgent, so the test also passes at night.
    const send = (id: string) =>
      createNotification({ id: `${id}_${run}`, userId: me.userId, type: "TEST", priority: 1, title: "Hello", titleAr: "أهلا", body: "b", deepLink: "/pulse" });
    const got = (id: string) => pushed.filter((p) => p.token === phone && p.data.id === `${id}_${run}`);
    const alerted = async (id: string) => (await prisma.notification.findUniqueOrThrow({ where: { id: `${id}_${run}` } })).alertedAt !== null;
    try {
      assert.equal((await link()).status, 200);
      await send("push_a");
      assert.deepEqual([got("push_a").length, got("push_a")[0].notification.title, got("push_a")[0].data.deepLink], [1, "أهلا", "/pulse"]);
      const polled = (await call("me", "POST", "/notifications/alerts")).body.items;
      assert.equal(polled.some((n: { id: string }) => n.id === `push_a_${run}`), false, "not shown a second time");

      // Firebase is down: the message is kept, waits, and goes out with the next turn of the clock.
      answer = () => new Response("down", { status: 503 });
      await send("push_b");
      assert.equal(await alerted("push_b"), false);
      answer = () => new Response("{}");
      await tick();
      assert.deepEqual([got("push_b").length, await alerted("push_b")], [2, true]);

      // The session ended everywhere: this phone hears nothing more.
      await prisma.user.update({ where: { id: me.userId }, data: { tokenVersion: { increment: 1 } } });
      await send("push_c");
      assert.equal(got("push_c").length, 0);
      await prisma.user.update({ where: { id: me.userId }, data: { tokenVersion: { decrement: 1 } } });

      // The app was removed from the phone.
      answer = () => new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 });
      await send("push_d");
      assert.equal(await prisma.deviceToken.count({ where: { token: phone } }), 0);

      // The owner turned phone alerts off.
      answer = () => new Response("{}");
      await link();
      await prisma.user.update({ where: { id: me.userId }, data: { pushEnabled: false } });
      await send("push_e");
      assert.equal(got("push_e").length, 0);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.FIREBASE_SERVICE_ACCOUNT;
      await prisma.user.update({ where: { id: me.userId }, data: { pushEnabled: true } });
      await prisma.deviceToken.deleteMany({ where: { token: phone } });
    }
  });

  it("answers the clock only with the secret", async () => {
    const hit = (secret?: string) => app.inject({ method: "POST", url: "/api/v1/internal/tick", headers: secret ? { "x-cron-secret": secret } : {} });
    assert.equal((await hit()).statusCode, 404);
    assert.equal((await hit("wrong")).statusCode, 404);
    const { value } = await prisma.appSetting.findUniqueOrThrow({ where: { key: "cron.secret" } });
    assert.equal((await hit(value)).statusCode, 200);
    assert.equal(JSON.stringify((await call("admin", "GET", "/admin/settings")).body).includes(value), false);
  });

  it("keeps reports private until Sterzo shares them, and feedback private always", async () => {
    const { id: serviceId } = await prisma.serviceCatalog.findFirstOrThrow({ where: { routeKey: "CAR_WASH" } });
    const job = await prisma.booking.create({ data: { reference: `T-${run}`, customerId: me.customerId, vehicleId, partnerId, branchId, serviceId, status: "CONFIRMED", preferredDate: "2026-01-01", preferredTime: "10:00" } });
    const key = `booking:${job.id}`;
    assert.equal((await call("me", "PUT", `/jobs/${key}/feedback`, { rating: 4 })).body.error, "JOB_OPEN");
    await prisma.booking.update({ where: { id: job.id }, data: { status: "COMPLETED" } });
    assert.equal((await call("me", "PUT", `/jobs/${key}/feedback`, { rating: 4 })).status, 200);
    assert.equal((await call("other", "PUT", `/jobs/${key}/feedback`, { rating: 1 })).status, 404);
    assert.equal((await call("partner", "GET", "/admin/feedback")).status, 403);

    const { id } = (await call("me", "POST", "/issues", { jobKey: key, category: "QUALITY", description: "Water spots on the bonnet" })).body;
    assert.equal((await call("partner", "GET", `/issues/${id}`)).status, 404);
    await call("admin", "PATCH", `/admin/issues/${id}`, { message: "Internal check", internal: true });
    assert.equal((await call("me", "GET", `/issues/${id}`)).body.updates.length, 0);
    await call("admin", "PATCH", `/admin/issues/${id}`, { sharedWithPartner: true, status: "AWAITING_INFO", message: "Please send a photo" });
    const shared = await call("partner", "GET", `/issues/${id}`);
    assert.deepEqual([shared.status, shared.body.customer.phone], [200, null]);
    assert.equal((await call("me", "POST", `/issues/${id}/messages`, { message: "Photo attached" })).body.status, "IN_REVIEW");
  });

  it("limits staff to their role and guards technical articles", async () => {
    const username = `content.${run}`;
    await call("admin", "POST", "/admin/staff", { name: "Writer", username, password: "TempPass#1", staffRole: "CONTENT" });
    await prisma.user.update({ where: { username }, data: { mustChangePassword: false } });
    token.writer = (await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { username, password: "TempPass#1" } })).json().token;
    for (const [url, status] of [["articles", 200], ["overview", 200], ["customers", 403], ["staff", 403], ["cases", 403]] as const) {
      assert.equal((await call("writer", "GET", `/admin/${url}`)).status, status, url);
    }
    const article = await prisma.ownersEditionArticle.findFirstOrThrow({ where: { status: "REVIEW", isTechnical: true } });
    assert.equal((await call("admin", "PATCH", `/admin/articles/${article.id}`, { status: "PUBLISHED" })).body.error, "REVIEW_REQUIRED");
    await generateSlots(branchId, localStamp(new Date()).slice(0, 10), 7);
  });
});
