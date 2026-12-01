import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";

import * as enquiryRoute from "../app/api/enquiries/route";
import { createEnquiryPostHandler } from "../lib/enquiries/http";
import { createEnquiryService } from "../lib/enquiries/service";
import { validateEnquiry } from "../lib/enquiries/validation";
import { createTestDatabase, type TestDatabase } from "./helpers/database";

const origin = "http://localhost:3000";
const validEnquiry = {
  name: "Jamie Seller",
  email: "jamie@example.test",
  stage: "starting",
  message: "I would like help preparing an art print range for my first shop.",
};

describe("Public shop enquiries", { concurrency: false }, () => {
  let database: TestDatabase;
  const fingerprintSecret = randomBytes(32).toString("hex");

  before(async () => { database = await createTestDatabase(); });
  beforeEach(async () => {
    await database.prisma.shopEnquiry.deleteMany();
    await database.prisma.enquiryRateLimit.deleteMany();
  });
  after(async () => { await database?.close(); });

  function handler(trustRailwayProxy = false) {
    const service = createEnquiryService(database.prisma, { fingerprintSecret, trustRailwayProxy });
    return createEnquiryPostHandler({ origin, submit: service.submit });
  }

  function request(input: unknown = validEnquiry, headers: Record<string, string> = {}) {
    return new Request(`${origin}/api/enquiries`, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(input),
    });
  }

  it("normalises useful contact details and validates required fields, limits and shop URLs", () => {
    assert.deepEqual(validateEnquiry({
      ...validEnquiry,
      name: " Jamie Seller ",
      email: " JAMIE@EXAMPLE.TEST ",
      shopUrl: "https://example.test/shop",
      supportArea: "launch",
      role: "admin",
      createdAt: "2000-01-01",
    }), {
      success: true,
      data: { ...validEnquiry, shopUrl: "https://example.test/shop", supportArea: "launch" },
    });
    const invalid = validateEnquiry({ name: " ", email: "bad", stage: "unknown", message: "Too short", supportArea: "other" });
    assert.equal(invalid.success, false);
    if (!invalid.success) assert.deepEqual(Object.keys(invalid.fieldErrors).sort(), ["email", "message", "name", "stage", "supportArea"]);
    for (const shopUrl of ["javascript:alert(1)", "file:///private", "https://user:secret@example.test", "https://example.test/" + "x".repeat(2048)]) {
      const result = validateEnquiry({ ...validEnquiry, shopUrl });
      assert.ok(!result.success && result.fieldErrors.shopUrl);
    }
    assert.equal(validateEnquiry({ ...validEnquiry, name: "x".repeat(101) }).success, false);
    assert.equal(validateEnquiry({ ...validEnquiry, message: "x".repeat(2001) }).success, false);
    assert.equal(validateEnquiry({ ...validEnquiry, email: "bad\u0000@example.test" }).success, false);
    assert.equal(validateEnquiry({ ...validEnquiry, stage: "existing", shopUrl: "" }).success, true);
  });

  it("stores an anonymous enquiry before returning success and exposes no public read handler", async () => {
    assert.deepEqual(Object.keys(enquiryRoute), ["POST"]);
    const response = await handler()(request({ ...validEnquiry, stage: "existing", supportArea: "manage", shopUrl: "https://example.test/shop" }));
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(response.headers.get("cache-control"), "no-store");
    const saved = await database.prisma.shopEnquiry.findMany();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].email, validEnquiry.email);
    assert.equal(saved[0].stage, "existing");
    assert.equal(saved[0].supportArea, "manage");
    assert.equal(saved[0].shopUrl, "https://example.test/shop");
    assert.ok(saved[0].createdAt instanceof Date);
  });

  it("rejects cross-origin, malformed, non-JSON and oversized requests without storing leads", async () => {
    const post = handler();
    assert.equal((await post(request(validEnquiry, { origin: "https://other.example.test" }))).status, 403);
    assert.equal((await post(request(validEnquiry, { origin: "" }))).status, 403);
    assert.equal((await post(request(validEnquiry, { "content-type": "text/plain" }))).status, 415);
    assert.equal((await post(request(validEnquiry, { "content-type": "application/jsonp" }))).status, 415);
    const malformed = new Request(`${origin}/api/enquiries`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: "{" });
    assert.equal((await post(malformed)).status, 400);
    assert.equal((await post(request({ ...validEnquiry, message: "x".repeat(17_000) }))).status, 413);
    assert.equal(await database.prisma.shopEnquiry.count(), 0);
    assert.equal(await database.prisma.enquiryRateLimit.count(), 0);
  });

  it("returns field errors and rejects the honeypot without faking an accepted enquiry", async () => {
    const invalid = await handler()(request({ ...validEnquiry, email: "not-an-email", message: "short" }));
    assert.equal(invalid.status, 400);
    const body = await invalid.json();
    assert.equal(typeof body.fieldErrors.email, "string");
    assert.equal(typeof body.fieldErrors.message, "string");
    const honeypot = await handler()(request({ ...validEnquiry, website: "https://spam.example.test" }));
    assert.equal(honeypot.status, 400);
    assert.equal((await honeypot.json()).success, undefined);
    assert.equal(await database.prisma.shopEnquiry.count(), 0);
  });

  it("validates Unicode message lengths against the database character boundaries", async () => {
    const post = handler();
    const tooShort = await post(request({ ...validEnquiry, message: "a".repeat(18) + "🎨" }));
    assert.equal(tooShort.status, 400);
    assert.equal(typeof (await tooShort.json()).fieldErrors.message, "string");
    assert.equal(await database.prisma.shopEnquiry.count(), 0);

    const minimum = "a".repeat(19) + "🎨";
    assert.equal((await post(request({ ...validEnquiry, message: minimum }))).status, 201);
    assert.equal((await database.prisma.shopEnquiry.findFirstOrThrow()).message, minimum);
    const maximum = "a".repeat(1999) + "🎨";
    assert.equal((await post(request({ ...validEnquiry, message: maximum }))).status, 201);
    assert.equal((await post(request({ ...validEnquiry, message: "a".repeat(2000) + "🎨" }))).status, 400);
    assert.equal(await database.prisma.shopEnquiry.count(), 2);
  });

  it("atomically limits concurrent enquiries from the same normalised email", async () => {
    const post = handler();
    const responses = await Promise.all(Array.from({ length: 7 }, (_, index) => post(request({
      ...validEnquiry, email: index % 2 ? "JAMIE@EXAMPLE.TEST" : validEnquiry.email,
    }))));
    assert.equal(responses.filter((response) => response.status === 201).length, 3);
    const blocked = responses.filter((response) => response.status === 429);
    assert.equal(blocked.length, 4);
    const retryAfter = Number(blocked[0].headers.get("retry-after"));
    assert.ok(retryAfter > 0 && retryAfter <= 900);
    assert.equal((await blocked[0].json()).success, undefined);
    assert.equal(await database.prisma.shopEnquiry.count(), 3);
    const buckets = await database.prisma.enquiryRateLimit.findMany();
    assert.equal(buckets.length, 1);
    assert.equal(buckets[0].count, 3);
    assert.match(buckets[0].key, /^[0-9a-f]{64}$/);
  });

  it("limits the trusted Railway client IP independently of email and ignores forged forwarded chains", async () => {
    const post = handler(true);
    for (let index = 0; index < 4; index++) {
      const response = await post(request({ ...validEnquiry, email: `seller-${index}@example.test` }, {
        "x-real-ip": "203.0.113.20",
        "x-forwarded-for": `198.51.100.${index + 1}`,
      }));
      assert.equal(response.status, index < 3 ? 201 : 429);
    }
    assert.equal(await database.prisma.shopEnquiry.count(), 3);
    // The blocked request rolls its new email bucket back as part of the same transaction.
    assert.equal(await database.prisma.enquiryRateLimit.count(), 4);
    for (const bucket of await database.prisma.enquiryRateLimit.findMany()) assert.match(bucket.key, /^[0-9a-f]{64}$/);
  });

  it("does not trust browser-supplied IP headers when Railway trust is disabled", async () => {
    const post = handler();
    for (let index = 0; index < 4; index++) {
      assert.equal((await post(request({ ...validEnquiry, email: `untrusted-${index}@example.test` }, {
        "x-real-ip": "203.0.113.20", "x-forwarded-for": "203.0.113.20",
      }))).status, 201);
    }
    assert.equal(await database.prisma.shopEnquiry.count(), 4);
    assert.equal(await database.prisma.enquiryRateLimit.count(), 4);
  });

  it("normalises equivalent trusted IPv6 spellings into the same limit", async () => {
    const post = handler(true);
    const addresses = ["2001:db8:0000:0000:0000:0000:0000:0001", "2001:db8::1"];
    for (let index = 0; index < 4; index++) {
      const response = await post(request({ ...validEnquiry, email: `ipv6-${index}@example.test` }, { "x-real-ip": addresses[index % 2] }));
      assert.equal(response.status, index < 3 ? 201 : 429);
    }
    assert.equal(await database.prisma.shopEnquiry.count(), 3);
  });

  it("accepts a fresh window and removes stale fingerprint buckets on a new submission", async () => {
    const post = handler();
    for (let index = 0; index < 3; index++) assert.equal((await post(request())).status, 201);
    await database.prisma.enquiryRateLimit.updateMany({ data: { windowStartedAt: new Date(Date.now() - 16 * 60 * 1000) } });
    await database.prisma.enquiryRateLimit.create({ data: { key: "0".repeat(64), windowStartedAt: new Date(Date.now() - 48 * 60 * 60 * 1000) } });
    assert.equal((await post(request())).status, 201);
    const buckets = await database.prisma.enquiryRateLimit.findMany();
    assert.equal(buckets.length, 1);
    assert.equal(buckets[0].count, 1);
    assert.equal(await database.prisma.shopEnquiry.count(), 4);
  });

  it("rolls back rate reservations and returns an honest unavailable response when storage fails", async () => {
    // This constraint exists only in the dedicated test database and simulates
    // a real PostgreSQL write failure after the rate buckets were reserved.
    await database.pool.query("ALTER TABLE shop_enquiries ADD CONSTRAINT enquiry_test_unavailable CHECK(false)");
    try {
      const response = await handler()(request());
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.success, undefined);
      assert.equal(typeof body.error, "string");
      assert.ok(!JSON.stringify(body).includes("enquiry_test_unavailable"));
      assert.equal(await database.prisma.shopEnquiry.count(), 0);
      assert.equal(await database.prisma.enquiryRateLimit.count(), 0);
    } finally {
      await database.pool.query("ALTER TABLE shop_enquiries DROP CONSTRAINT enquiry_test_unavailable");
    }
    assert.equal((await handler()(request())).status, 201);
  });

  it("returns unavailable when the real route has no database configuration", async () => {
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const response = await enquiryRoute.POST(request());
      assert.equal(response.status, 503);
      assert.equal((await response.json()).success, undefined);
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });
});
