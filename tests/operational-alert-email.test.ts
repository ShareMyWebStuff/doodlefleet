import assert from "node:assert/strict";
import test from "node:test";
import { createOperationalEmailAdapter } from "../lib/operational-alerts/delivery";
import type { OperationalNotification } from "../lib/operational-alerts/policy";

test("PP044 transactional email uses one safe idempotent attempt and retains unknown outcomes without logging provider data", async (t) => {
  const originalFetch = globalThis.fetch, oldKey = process.env.RESEND_API_KEY, oldFrom = process.env.RESEND_FROM_EMAIL, oldDebug = process.env.RESEND_DEBUG;
  const message: OperationalNotification = { idempotencyKey: "operational-alert:fixture-delivery", recipient: { id: "fixture-member", email: "operator@example.test" }, workspaceId: "fixture-workspace", alertId: "fixture-alert", type: "render_failed", subject: "DoodleFleet: Failed render", text: "An operational issue needs attention. Sign in to review the protected record.", href: "/workspaces/fixture-workspace/alerts/fixture-alert" };
  const requests: { headers: Headers; body: string }[] = [], logs: unknown[][] = [], originalError = console.error, originalLog = console.log;
  let response: () => Promise<Response> = async () => Response.json({ id: "fixture-delivery" });
  globalThis.fetch = async (_url, input) => { requests.push({ headers: new Headers(input?.headers), body: String(input?.body ?? "") }); return response(); };
  console.error = (...values) => { logs.push(values); }; console.log = (...values) => { logs.push(values); };
  try {
    await t.test("missing channel configuration records failure without a provider request", async () => {
      delete process.env.RESEND_API_KEY; delete process.env.RESEND_FROM_EMAIL;
      assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "failed" }); assert.equal(requests.length, 0);
    });
    process.env.RESEND_API_KEY = "re_PRIVATE-FIXTURE-KEY"; process.env.RESEND_FROM_EMAIL = "DoodleFleet <notices@example.test>";
    await t.test("a confirmed send retains the stable idempotency key and safe body", async () => {
      assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "sent" });
      assert.equal(requests.at(-1)?.headers.get("Idempotency-Key"), message.idempotencyKey);
      const body = JSON.parse(requests.at(-1)!.body); assert.equal(body.subject, message.subject); assert.equal(body.text, message.text);
    });
    await t.test("a provider rejection is separate from the source issue and its body is not exposed", async () => {
      response = async () => Response.json({ name: "validation_error", message: "PRIVATE-BUYER-ADDRESS PRIVATE-CREDENTIAL" }, { status: 422 });
      assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "failed" });
    });
    await t.test("a lost response remains unknown and triggers no automatic second send", async () => {
      response = async () => { throw new Error("PRIVATE-BUYER-NAME PRIVATE-CREDENTIAL"); };
      const before = requests.length; assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "unknown" }); assert.equal(requests.length, before + 1);
    });
    await t.test("server, rate-limit and concurrent-idempotency responses remain uncertain", async () => {
      for (const [status, name] of [[500, "application_error"], [429, "rate_limit_exceeded"], [409, "concurrent_idempotent_requests"]] as const) {
        response = async () => Response.json({ name, message: "PRIVATE-PROVIDER-BODY" }, { status });
        assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "unknown" });
      }
    });
    await t.test("SDK debug environment cannot print recipient or provider bodies", async () => {
      process.env.RESEND_DEBUG = "true";
      response = async () => Response.json({ name: "validation_error", message: "PRIVATE-PROVIDER-BODY" }, { status: 422 });
      assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "failed" });
      assert.deepEqual(logs, []); assert.equal(process.env.RESEND_DEBUG, "true");
    });
    await t.test("an incomplete provider response stays unknown and application logs stay empty", async () => {
      response = async () => Response.json({});
      assert.deepEqual(await createOperationalEmailAdapter().send(message), { outcome: "unknown" }); assert.deepEqual(logs, []);
    });
  } finally {
    globalThis.fetch = originalFetch; console.error = originalError; console.log = originalLog;
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
    if (oldDebug === undefined) delete process.env.RESEND_DEBUG; else process.env.RESEND_DEBUG = oldDebug;
  }
});
