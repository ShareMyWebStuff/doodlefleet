import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "../generated/prisma/client";
import { collectAlertSources } from "../lib/operational-alerts/sources";
import { assertAlertSourceAccess } from "../lib/operational-alerts/access";
import { WorkspaceAccessError } from "../lib/workspaces/access";

const workspaceId = "workspace-one", ownerId = "merchant-owner", at = new Date("2026-12-03T12:00:00Z");
const owner = { id: ownerId, name: "Merchant", email: "owner@example.test", role: "seller", emailVerified: true, banned: false };
const operator = { ...owner, id: "operator-one", name: "Operator" }, reviewer = { ...owner, id: "reviewer-one", name: "Reviewer" }, admin = { ...owner, id: "admin-one", role: "admin" };
const people = [owner, operator, reviewer, admin];
function fixture(overrides: Record<string, unknown> = {}) {
  const empty = { findMany: async () => [] };
  return {
    $queryRaw: async () => [{ present: false }],
    user: { findUnique: async ({ where }: { where: { id: string } }) => people.find((person) => person.id === where.id) ?? null },
    workspace: { findUnique: async () => ({ id: workspaceId, name: "Merchant workspace", ownerId }) },
    workspaceMembership: { findUnique: async ({ where }: { where: { workspaceId_userId: { userId: string } } }) => where.workspaceId_userId.userId === operator.id ? { role: "operator" } : where.workspaceId_userId.userId === reviewer.id ? { role: "reviewer" } : null },
    artworkRender: empty, etsySyncJob: empty, etsyPublishJob: empty, etsyReceiptJob: empty, etsyShopConnection: empty,
    supplierAccountConnection: empty, approvalRequest: empty, orderReadinessHold: empty, supplierSubmissionIntent: empty, etsyDispatchIntent: empty,
    ...overrides,
  } as unknown as Prisma.TransactionClient;
}
const render = { id: "render-one", inputVersionId: "immutable-master-version", settings: { maxEdge: 1600 }, status: "failed", updatedAt: at,
  jobs: [{ job: { id: "render-job", requesterId: operator.id, createdAt: at } }], retries: [] };

test("PP044 a due-today approval becomes overdue only after its UTC date passes", async () => {
  const tx = fixture({ approvalRequest: { findMany: async () => [{ id: "approval-one", status: "pending", approverId: ownerId, titleVersion: 2, dueDate: new Date("2026-12-03T00:00:00Z"), updatedAt: at }] } });
  const today = (await collectAlertSources(tx, workspaceId, new Date("2026-12-03T23:59:59.999Z"))).find((item) => item.subjectType === "approval")!;
  assert.equal(today.state, "resolved");
  const tomorrow = (await collectAlertSources(tx, workspaceId, new Date("2026-12-04T00:00:00.000Z"))).find((item) => item.subjectType === "approval")!;
  assert.equal(tomorrow.state, "open"); assert.equal(tomorrow.ownerId, ownerId); assert.equal(tomorrow.version, "2");
});

test("PP044 an uncertain Etsy write requires readback while a confirmed field does not", async () => {
  const row = { id: "sync-one", status: "needs_attention", shopId: "shop-one", reviewId: "exact-reviewed-revision", requesterId: ownerId, updatedAt: at,
    items: [{ status: "needs_attention", errorKind: "outcome_unknown", writeAttemptedAt: at }] };
  const tx = fixture({ etsySyncJob: { findMany: async () => [row] } });
  let current = (await collectAlertSources(tx, workspaceId, at))[0];
  assert.equal(current.actionLabel, "Check Etsy outcome"); assert.equal(current.href, `/workspaces/${workspaceId}/sync-jobs/sync-one`);
  row.status = "running"; row.items[0].status = "running"; row.items[0].errorKind = "";
  current = (await collectAlertSources(tx, workspaceId, at))[0]; assert.equal(current.state, "recovering"); assert.equal(current.actionLabel, "Check Etsy outcome");
  row.status = "completed"; row.items[0].status = "confirmed";
  current = (await collectAlertSources(tx, workspaceId, at))[0]; assert.equal(current.state, "resolved"); assert.equal(current.actionLabel, "Open sync result");
});

test("PP044 connection retries retain their recovery epoch and a healthy check starts a new epoch", async () => {
  const row = { shopId: "shop-one", status: "reconnect_required", generation: 2, lastCheckAt: at, lastSuccessfulCheck: new Date("2026-12-01T12:00:00Z"), operationId: null as string | null, operationExpiresAt: null as Date | null };
  const tx = fixture({ etsyShopConnection: { findMany: async () => [row] }, etsyOAuthAttempt: { findFirst: async () => null } });
  const original = (await collectAlertSources(tx, workspaceId, at))[0]; assert.equal(original.state, "open");
  row.status = "pending"; row.generation++;
  const retry = (await collectAlertSources(tx, workspaceId, at))[0]; assert.equal(retry.sourceKey, original.sourceKey); assert.equal(retry.state, "recovering");
  // Even if no alert poll observes the successful interval, its recorded check
  // differentiates a later genuine failure from replaying this same failure.
  row.lastSuccessfulCheck = new Date("2026-12-03T11:00:00Z"); row.status = "reconnect_required";
  const later = (await collectAlertSources(tx, workspaceId, at))[0]; assert.notEqual(later.sourceKey, original.sourceKey); assert.equal(later.state, "open");
});

test("PP044 reopened line holds have a fresh occurrence and never copy buyer notes or stored destinations", async () => {
  const row = { id: "hold-one", status: "open", orderId: "order-one", lineId: "line-one", assigneeId: operator.id, updatedAt: at,
    sourceFingerprint: "safe-fingerprint", order: { shopId: "shop-one" }, events: [] as { sequence: bigint }[],
    title: "PRIVATE BUYER NAME", message: "PRIVATE ADDRESS", nextAction: "PRIVATE PERSONALISATION", href: "https://example.invalid/?credential=SECRET" };
  const tx = fixture({ orderReadinessHold: { findMany: async () => [row] } });
  const original = (await collectAlertSources(tx, workspaceId, at))[0]; assert.equal(original.ownerId, operator.id);
  assert.equal(original.href, `/workspaces/${workspaceId}/orders/order-one#hold-hold-one`);
  assert.doesNotMatch(JSON.stringify(original), /PRIVATE|SECRET|example\.invalid/u);
  row.events = [{ sequence: 42n }];
  const reopened = (await collectAlertSources(tx, workspaceId, at))[0]; assert.notEqual(original.sourceKey, reopened.sourceKey);
});

test("PP044 alert access uses the current source role and rebuilds its destination", async () => {
  const tx = fixture({ artworkRender: { findMany: async () => [render] } }), current = (await collectAlertSources(tx, workspaceId, at))[0];
  assert.equal((await assertAlertSourceAccess(tx, operator, workspaceId, { ...current, href: "https://untrusted.invalid" }, at)).href, `/workspaces/${workspaceId}/jobs/render-job`);
  await assert.rejects(assertAlertSourceAccess(tx, reviewer, workspaceId, current, at), (error) => error instanceof WorkspaceAccessError && error.status === 403);
  await assert.rejects(assertAlertSourceAccess(tx, admin, workspaceId, current, at), (error) => error instanceof WorkspaceAccessError && error.status === 403);
});

test("PP044 a revoked reviewer authorization cannot open an already-known approval alert", async () => {
  const request = { id: "approval-one", status: "pending", approverId: reviewer.id, titleVersion: 1, dueDate: new Date("2026-12-01"), updatedAt: at, subjectKind: "title", authorizedById: ownerId as string | null, authorizedAt: at };
  const tx = fixture({ approvalRequest: { findMany: async () => [request], findFirst: async () => request } }), current = (await collectAlertSources(tx, workspaceId, at))[0];
  await assertAlertSourceAccess(tx, reviewer, workspaceId, current, at);
  request.authorizedById = null;
  await assert.rejects(assertAlertSourceAccess(tx, reviewer, workspaceId, current, at), (error) => error instanceof WorkspaceAccessError && error.status === 403);
});

test("PP044 private proof render alerts use the exact proof line and remain owner-only", async () => {
  const proofRender = { ...render, settings: { kind: "buyer-proof-production" }, jobs: [] };
  const proof = { id: "proof-version-one", lineId: "line-one", orderId: "order-one", requesterId: ownerId, state: { currentVersionId: "proof-version-one" } };
  const tx = fixture({ artworkRender: { findMany: async () => [proofRender] }, buyerProofVersion: { findFirst: async () => proof }, order: { findFirst: async () => ({ shopId: "shop-one" }) } });
  const current = (await collectAlertSources(tx, workspaceId, at))[0];
  assert.equal(current.subjectType, "buyer_proof_render"); assert.equal(current.href, `/workspaces/${workspaceId}/proofs/line-one`);
  await assertAlertSourceAccess(tx, owner, workspaceId, current, at);
  await assert.rejects(assertAlertSourceAccess(tx, operator, workspaceId, current, at), (error) => error instanceof WorkspaceAccessError && error.status === 403);
  // A malicious generic-render subject cannot bypass the proof page's grant.
  await assert.rejects(assertAlertSourceAccess(tx, operator, workspaceId, { ...current, subjectType: "render" }, at), (error) => error instanceof WorkspaceAccessError && error.status === 404);
  proof.state.currentVersionId = "replacement-proof-version";
  assert.equal((await collectAlertSources(tx, workspaceId, at))[0].state, "resolved");
});

test("PP044 supplier acceptance and its outstanding payment remain independent operational facts", async () => {
  const intent = { id: "supplier-intent", status: "submitted", orderId: "order-one", shopId: "shop-one", requesterId: operator.id,
    snapshotHash: "exact-file-and-line-snapshot", updatedAt: at, sendStartedAt: at, lastCheckedAt: at,
    supplierOrderId: "supplier-order-one", paymentStatus: "unpaid", events: [] as { id: string }[] };
  const tx = fixture({ supplierSubmissionIntent: { findMany: async () => [intent] }, supplierShopFulfilment: { findFirst: async () => ({ fallbackOwnerId: ownerId }) } });
  let records = await collectAlertSources(tx, workspaceId, at), payment = records.find((item) => item.subjectType === "supplier_payment")!;
  assert.equal(records.find((item) => item.subjectType === "supplier_submission")?.state, "resolved");
  assert.equal(payment.state, "open"); assert.equal(payment.ownerId, ownerId); assert.equal(payment.actionLabel, "Review supplier payment");
  assert.equal(payment.href, `/workspaces/${workspaceId}/orders/order-one/submit`);
  const occurrence = payment.sourceKey;
  intent.status = "queued";
  payment = (await collectAlertSources(tx, workspaceId, at)).find((item) => item.subjectType === "supplier_payment")!;
  assert.equal(payment.state, "recovering"); assert.equal(payment.sourceKey, occurrence);
  intent.status = "submitted"; intent.paymentStatus = "paid"; intent.events = [{ id: "confirmed-paid-event" }];
  records = await collectAlertSources(tx, workspaceId, at); assert.equal(records.find((item) => item.subjectType === "supplier_payment")?.state, "resolved");
  intent.paymentStatus = "pending";
  payment = (await collectAlertSources(tx, workspaceId, at)).find((item) => item.subjectType === "supplier_payment")!;
  assert.equal(payment.state, "open"); assert.notEqual(payment.sourceKey, occurrence);
});
