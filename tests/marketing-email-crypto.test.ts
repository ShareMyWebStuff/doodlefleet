import assert from "node:assert/strict";
import test from "node:test";
import { createMarketingEmailCrypto } from "../lib/marketing-email/crypto";

const configuration = { encryptionKey: Buffer.alloc(32, 7).toString("base64"), suppressionKey: Buffer.alloc(32, 8).toString("base64") };
test("PP054 private email encryption binds the exact workspace/contact context and detects tampering", () => {
  const crypto = createMarketingEmailCrypto(configuration), address = "private-consenting-reader@example.test", envelope = crypto.encrypt(address, "workspace-a/contact-a");
  assert.ok(!envelope.includes(address)); assert.equal(crypto.decrypt(envelope, "workspace-a/contact-a"), address); assert.throws(() => crypto.decrypt(envelope, "workspace-b/contact-a"));
  const parts = envelope.split("."); parts[3] = (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1); assert.throws(() => crypto.decrypt(parts.join("."), "workspace-a/contact-a"));
});
test("PP054 suppression keys are stable for one merchant and address without retaining the plaintext address", () => {
  const crypto = createMarketingEmailCrypto(configuration), address = "Reader@Example.Test", key = crypto.addressKey("workspace-a", address);
  assert.equal(key, crypto.addressKey("workspace-a", " reader@example.test ")); assert.notEqual(key, crypto.addressKey("workspace-b", address)); assert.match(key, /^[a-f\d]{64}$/u); assert.ok(!key.includes("reader"));
  assert.throws(() => createMarketingEmailCrypto({ ...configuration, suppressionKey: "not-a-valid-secret" }).addressKey("workspace-a", address));
});
test("PP054 a purpose-specific withdrawal capability cannot be changed to target another merchant or purpose", () => {
  const crypto = createMarketingEmailCrypto(configuration), scope = { workspaceId: "workspace-a", audienceId: "audience-a", contactId: "contact-a", addressKey: crypto.addressKey("workspace-a", "reader@example.test"), purpose: "collection_news" as const }, token = crypto.signWithdrawal(scope);
  assert.deepEqual(crypto.verifyWithdrawal(token), scope); assert.ok(!token.includes("reader@example.test"));
  const parts = token.split("."); parts[1] = Buffer.from(JSON.stringify({ ...scope, purpose: "feedback_request" })).toString("base64url"); assert.throws(() => crypto.verifyWithdrawal(parts.join("."))); assert.throws(() => crypto.verifyWithdrawal("invalid"));
});
