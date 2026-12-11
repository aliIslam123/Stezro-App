import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

describe("STERZO AUTOMOBILI — Core Backend Integration & Security Tests", () => {
  let app: FastifyInstance;
  let adminToken: string;
  let partnerToken: string;
  let partner2Token: string;
  let customerToken: string;
  let customer2Token: string;
  let bmwId: string;
  let partner1Id: string;
  let branch1Id: string;
  let serviceId: string;

  before(async () => {
    process.env.NODE_ENV = "test";
    app = await buildApp();
    await app.ready();

    // Login Admin
    const adminRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "admin@sterzo.eg", password: "SterzoAdmin@2026", portal: "ADMIN" },
    });
    assert.equal(adminRes.statusCode, 200);
    adminToken = adminRes.json().token;

    // Login Partner 1
    const p1Res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "bavarian@sterzo.eg", password: "SterzoPartner@2026", portal: "PARTNER" },
    });
    assert.equal(p1Res.statusCode, 200);
    partnerToken = p1Res.json().token;
    partner1Id = p1Res.json().user.partnerId;

    // Login Partner 2
    const p2Res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "roadside@sterzo.eg", password: "SterzoPartner@2026", portal: "PARTNER" },
    });
    assert.equal(p2Res.statusCode, 200);
    partner2Token = p2Res.json().token;

    // Customer 1 email/password login
    const c1Login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "m.sherif@example.eg", password: "SterzoCustomer@2026" },
    });
    assert.equal(c1Login.statusCode, 200);
    customerToken = c1Login.json().token;

    // Customer 2 email/password login
    const customer2PasswordHash = await bcrypt.hash("AnotherCustomer@2026", 10);
    await prisma.user.upsert({
      where: { phone: "+201099887766" },
      update: { email: "other.customer@sterzo.test", passwordHash: customer2PasswordHash },
      create: {
        name: "OTHER CUSTOMER",
        email: "other.customer@sterzo.test",
        phone: "+201099887766",
        passwordHash: customer2PasswordHash,
        accountType: "CUSTOMER",
        customer: { create: {} },
      },
    });
    const c2Login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "other.customer@sterzo.test", password: "AnotherCustomer@2026" },
    });
    assert.equal(c2Login.statusCode, 200);
    customer2Token = c2Login.json().token;

    // Fetch Garage & Partner metadata
    const garageRes = await app.inject({
      method: "GET",
      url: "/api/v1/garage",
      headers: { authorization: `Bearer ${customerToken}` },
    });
    bmwId = garageRes.json().vehicles[0].id;

    const partnersRes = await app.inject({ method: "GET", url: "/api/v1/partners" });
    const p1 = partnersRes.json().items.find((p: { id: string }) => p.id === partner1Id);
    branch1Id = p1.branches[0].id;

    const servicesRes = await app.inject({ method: "GET", url: "/api/v1/services" });
    serviceId = servicesRes.json().items[0].id;
  });

  after(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it("enforces vehicle ownership authorization (Customer 2 cannot view Customer 1 vehicle)", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/vehicles/${bmwId}`,
      headers: { authorization: `Bearer ${customer2Token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error, "VEHICLE_ACCESS_DENIED");
  });

  it("activates a vehicle via QR token and prevents replay attacks", async () => {
    const genRes = await app.inject({
      method: "POST",
      url: "/api/v1/vehicle-activation/admin/qr/generate",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { vehicleId: bmwId, expiresInDays: 7 },
    });
    assert.equal(genRes.statusCode, 200);
    const { rawToken } = genRes.json();

    const act1 = await app.inject({
      method: "POST",
      url: "/api/v1/vehicle-activation/qr/verify",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { token: rawToken },
    });
    assert.equal(act1.statusCode, 200);
    assert.equal(act1.json().activated, true);

    const act2 = await app.inject({
      method: "POST",
      url: "/api/v1/vehicle-activation/qr/verify",
      headers: { authorization: `Bearer ${customer2Token}` },
      payload: { token: rawToken },
    });
    assert.equal(act2.statusCode, 409);
    assert.equal(act2.json().error, "QR_ALREADY_USED");
  });

  it("prevents double booking on a capacity-1 slot and enforces partner isolation", async () => {
    const testDate = "2027-01-15";
    const slot = await prisma.bookingSlot.upsert({
      where: { branchId_slotDate_startTime: { branchId: branch1Id, slotDate: testDate, startTime: "10:00" } },
      update: { capacity: 1, reservedCount: 0, status: "AVAILABLE" },
      create: {
        partnerId: partner1Id,
        branchId: branch1Id,
        slotDate: testDate,
        startTime: "10:00",
        endTime: "11:00",
        capacity: 1,
        reservedCount: 0,
        status: "AVAILABLE",
      },
    });

    const bk1 = await app.inject({
      method: "POST",
      url: "/api/v1/bookings",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        vehicleId: bmwId,
        partnerId: partner1Id,
        branchId: branch1Id,
        serviceId,
        slotId: slot.id,
        idempotencyKey: `idem-${Date.now()}`,
      },
    });
    assert.equal(bk1.statusCode, 201);
    const bookingId = bk1.json().id;

    const bk2 = await app.inject({
      method: "POST",
      url: "/api/v1/bookings",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        vehicleId: bmwId,
        partnerId: partner1Id,
        branchId: branch1Id,
        serviceId,
        slotId: slot.id,
      },
    });
    assert.equal(bk2.statusCode, 409);
    assert.equal(bk2.json().error, "SLOT_UNAVAILABLE");

    // Partner 2 cannot confirm Partner 1's booking
    const p2Confirm = await app.inject({
      method: "PATCH",
      url: `/api/v1/bookings/${bookingId}/status`,
      headers: { authorization: `Bearer ${partner2Token}` },
      payload: { status: "CONFIRMED" },
    });
    assert.equal(p2Confirm.statusCode, 403);

    // Partner 1 confirms the booking
    const p1Confirm = await app.inject({
      method: "PATCH",
      url: `/api/v1/bookings/${bookingId}/status`,
      headers: { authorization: `Bearer ${partnerToken}` },
      payload: { status: "CONFIRMED" },
    });
    assert.equal(p1Confirm.statusCode, 200);
    assert.equal(p1Confirm.json().status, "CONFIRMED");
  });

  it("verifies invoices only via Admin, credits points once, and redeems rewards atomically", async () => {
    const invNum = `INV-${Date.now()}`;
    const uploadRes = await app.inject({
      method: "POST",
      url: "/api/v1/invoices",
      headers: { authorization: `Bearer ${partnerToken}` },
      payload: {
        vehicleId: bmwId,
        providerName: "Bavarian Auto Care",
        invoiceNumber: invNum,
        invoiceDate: "2026-12-09",
        amountEgp: 5000,
        serviceCategory: "SERVICE_BAY",
        filePath: "private/test-invoice.pdf",
      },
    });
    assert.equal(uploadRes.statusCode, 201);
    const invoiceId = uploadRes.json().id;

    const partnerReview = await app.inject({
      method: "POST",
      url: `/api/v1/invoices/${invoiceId}/review`,
      headers: { authorization: `Bearer ${partnerToken}` },
      payload: { decision: "VERIFIED" },
    });
    assert.equal(partnerReview.statusCode, 403);

    const adminReview = await app.inject({
      method: "POST",
      url: `/api/v1/invoices/${invoiceId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "VERIFIED", notes: "Verified receipt" },
    });
    assert.equal(adminReview.statusCode, 200);
    assert.equal(adminReview.json().ledgerEntry.points, 500);

    const duplicateReview = await app.inject({
      method: "POST",
      url: `/api/v1/invoices/${invoiceId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { decision: "VERIFIED" },
    });
    assert.equal(duplicateReview.statusCode, 409);

    const rewardsRes = await app.inject({ method: "GET", url: "/api/v1/rewards" });
    const reward = rewardsRes.json().items.find((r: { pointsRequired: number }) => r.pointsRequired === 500);
    assert.ok(reward);

    const redeemRes = await app.inject({
      method: "POST",
      url: `/api/v1/rewards/${reward.id}/redeem`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(redeemRes.statusCode, 201);
    assert.ok(redeemRes.json().code.includes("STZ-RWD-"));
  });

  it("supports admin-issued username accounts with a forced password change", async () => {
    const username = `owner.${Date.now()}`;
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/admin/customers",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Issued Owner", username, password: "TempPass#1" },
    });
    assert.equal(createRes.statusCode, 201);
    assert.equal(createRes.json().mustChangePassword, true);

    const firstLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: username.toUpperCase(), password: "TempPass#1" },
    });
    assert.equal(firstLogin.statusCode, 200);
    assert.equal(firstLogin.json().mustChangePassword, true);
    const token = firstLogin.json().token;

    const wrongCurrent = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: "nope", newPassword: "MyNewPass#2026" },
    });
    assert.equal(wrongCurrent.statusCode, 400);

    const changeRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: "TempPass#1", newPassword: "MyNewPass#2026", newUsername: `${username}.x` },
    });
    assert.equal(changeRes.statusCode, 200);

    const oldPassword = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: `${username}.x`, password: "TempPass#1" },
    });
    assert.equal(oldPassword.statusCode, 401);

    const relogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: `${username}.x`, password: "MyNewPass#2026" },
    });
    assert.equal(relogin.statusCode, 200);
    assert.equal(relogin.json().mustChangePassword, false);

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/v1/admin/customers",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { name: "Not Allowed", username: "nobody1", password: "TempPass#1" },
    });
    assert.equal(duplicate.statusCode, 403);
  });

  it("lets seeded accounts sign in with their username", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: "msherif", password: "SterzoCustomer@2026" },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().user.username, "msherif");
  });
});
