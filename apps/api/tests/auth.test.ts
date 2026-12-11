import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { authRoutes } from "../src/routes/auth.js";

describe("Authentication routes", () => {
  const app = Fastify();

  before(async () => {
    await app.register(authRoutes, { prefix: "/api/v1/auth" });
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it("does not expose the retired OTP authentication endpoints", async () => {
    const requestRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/otp/request",
      payload: { phone: "+201012345678" },
    });
    const verifyRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/otp/verify",
      payload: { phone: "+201012345678", code: "123456" },
    });

    assert.equal(requestRes.statusCode, 404);
    assert.equal(verifyRes.statusCode, 404);
  });
});
