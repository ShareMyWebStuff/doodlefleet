import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { formatWithOptions } from "node:util";
import test from "node:test";
import { createOperationalAlertService } from "../lib/operational-alerts/service";
import type { OperationalAlertRecord, OperationalNotification, OperationalNotificationAdapter } from "../lib/operational-alerts/policy";
import { createTestDatabase } from "./helpers/database";
import { operationalAlertFixtures } from "./helpers/operational-alerts-fixtures";

const baseURL = "https://doodlefleet.example.test";
const denied = (error: unknown) => error instanceof Error && "status" in error && [400, 403, 404, 409].includes(Number(error.status));
const privateValues = ["PRIVATE_BUYER_NAME", "PRIVATE_SECOND_ADDRESS", "PRIVATE_CITY", "PRIVATE_POSTCODE", "Fixture Buyer", "1 Example Street", "Elodie", "psk_live_", "X-Amz-Signature", "Bearer "];

test("PP044 operational occurrences, safe transactional delivery and current source access survive retries and revocation", { timeout: 360_000 }, async (t) => {
  const database = await createTestDatabase(), oldFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls++; throw new Error("This operational alert fixture disables live provider calls."); };
  t.after(async () => { globalThis.fetch = oldFetch; await database.close(); });
  const fixture = await operationalAlertFixtures(database, baseURL, randomBytes(48).toString("hex"));
  const { owner, operator, reviewer, stranger, admin, workspace } = fixture;
  const sends: OperationalNotification[] = [], logs: string[] = [];
  let failOwnerRender = false, unknownHoldDelivery = false;
  const adapter: OperationalNotificationAdapter = { async send(message) {
    sends.push(structuredClone(message));
    if (message.recipient.id === owner.id && message.type === "render_failed" && failOwnerRender) return { outcome: "failed" };
    if (message.type === "fulfilment_hold" && unknownHoldDelivery) return { outcome: "unknown" };
    return { outcome: "sent" };
  } };
  const service = () => createOperationalAlertService({ database: database.prisma, notificationAdapter: adapter, baseURL, now: fixture.now });
  const originalConsole = { log: console.log, warn: console.warn, error: console.error };
  for (const key of ["log", "warn", "error"] as const) console[key] = (...values: unknown[]) => { logs.push(formatWithOptions({ depth: 6 }, ...values)); };
  t.after(() => Object.assign(console, originalConsole));
  async function alerts(person = owner, status: "open" | "resolved" = "open") { return (await service().list(person, workspace.id, { status })).records; }
  function source(rows: OperationalAlertRecord[], prefix: string) { const found = rows.find((row) => row.source.sourceKey.startsWith(prefix)); assert.ok(found, `The current ${prefix} occurrence is visible to its authorised reader.`); return found; }
  let firstJob: Awaited<ReturnType<typeof fixture.failRender>>, firstAlert: OperationalAlertRecord, laterAlert: OperationalAlertRecord;

  await t.test("preferences are workspace-specific and source authority filters each in-app record", async () => {
    assert.deepEqual((await service().preferences(operator, workspace.id)).emailTypes, []);
    await service().savePreferences(operator, workspace.id, { emailTypes: ["render_failed"] });
    assert.deepEqual((await service().preferences(operator, fixture.personalWorkspace.id)).emailTypes, []);
    await assert.rejects(async () => service().savePreferences(operator, workspace.id, { emailTypes: ["render_failed"], userId: owner.id }), denied);
    await assert.rejects(async () => service().savePreferences(operator, workspace.id, { emailTypes: ["unsupported_channel"] }), denied);
    for (const person of [stranger, admin]) { await assert.rejects(service().list(person, workspace.id), denied); await assert.rejects(service().preferences(person, workspace.id), denied); }
    const reviewerRows = await alerts(reviewer);
    assert.ok(reviewerRows.some((row) => row.type === "approval_overdue" && row.source.subjectId === fixture.overdueApproval.id));
    assert.ok(reviewerRows.every((row) => row.type === "approval_overdue"), "A named reviewer does not learn private artwork, shop or order holds through alerts.");
  });

  await t.test("three replays and a restarted worker retain one render occurrence and one opted-in notification", async () => {
    firstJob = await fixture.failRender();
    await service().reconcile(workspace.id); firstAlert = source(await alerts(operator), `render:${firstJob.items[0].id}`);
    await service().reconcile(workspace.id); await service().reconcile(workspace.id);
    const replayed = source(await alerts(operator), `render:${firstJob.items[0].id}`);
    assert.equal(replayed.id, firstAlert.id); assert.equal(replayed.source.ownerId, operator.id); assert.ok(replayed.ownerName.includes("operator"));
    assert.ok(replayed.source.lastAttemptAt); assert.ok(replayed.currentSourceHref.includes(firstJob.job.id));
    await Promise.all([service().processNotifications({ limit: 20 }), service().processNotifications({ limit: 20 })]);
    const notifications = sends.filter((message) => message.alertId === firstAlert.id && message.recipient.id === operator.id);
    assert.equal(notifications.length, 1); assert.equal(new Set(notifications.map((message) => message.idempotencyKey)).size, 1);
    assert.equal((await service().detail(operator, workspace.id, firstAlert.id)).deliveries.filter((row) => row.recipientId === operator.id && row.status === "sent").length, 1);
    await service().detail(operator, workspace.id, firstAlert.id);
    assert.equal((await fixture.renders.get(operator, workspace.id, firstJob.job.id)).items[0].status, "failed", "Reading an alert never retries or acknowledges the failed source.");
  });

  await t.test("a queued recovery retains its occurrence, success resolves it and a later opted-out failure is fresh", async () => {
    await fixture.recoverRender(firstJob); await service().reconcile(workspace.id);
    assert.equal(source(await alerts(operator), `render:${firstJob.items[0].id}`).id, firstAlert.id);
    assert.equal((await fixture.renderWorker().runOnce()).completed, 1); await service().reconcile(workspace.id);
    assert.equal((await service().detail(operator, workspace.id, firstAlert.id)).alert.status, "resolved");
    await service().savePreferences(operator, workspace.id, { emailTypes: [] });
    const later = await fixture.failRender(1024); await service().reconcile(workspace.id);
    laterAlert = source(await alerts(operator), `render:${later.items[0].id}`); assert.notEqual(laterAlert.id, firstAlert.id);
    await service().processNotifications({ limit: 20 });
    assert.equal(sends.filter((message) => message.recipient.id === operator.id).length, 1, "Opting out leaves the later issue visible without sending it by email.");
    assert.equal((await alerts(operator)).filter((row) => row.type === "render_failed").length, 1);
  });

  await t.test("failed delivery is separate from the failed render and retains a safe actionable outcome", async () => {
    failOwnerRender = true;
    await service().savePreferences(owner, workspace.id, { emailTypes: ["render_failed"] });
    await service().reconcile(workspace.id); await service().processNotifications({ limit: 20 });
    const current = await service().detail(owner, workspace.id, laterAlert.id);
    assert.equal(current.alert.status, "open");
    const failed = current.deliveries.find((row) => row.recipientId === owner.id && row.status === "failed"); assert.ok(failed); assert.ok(failed.lastAttemptAt); assert.ok(failed.lastError ?? failed.outcome);
    assert.equal((await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: current.alert.source.subjectId } })).status, "failed");
    failOwnerRender = false;
    await service().savePreferences(owner, workspace.id, { emailTypes: [] });
  });

  await t.test("an uncertain Etsy write offers readback and its recovery leaves the independent fulfilment hold open", async () => {
    const unknown = await fixture.unknownSync(); await service().reconcile(workspace.id);
    const rows = await alerts(), sync = source(rows, `etsy_sync:${unknown.job.id}`), hold = source(rows, "readiness_hold:");
    assert.match(sync.actionLabel, /check etsy outcome/iu); assert.ok(sync.currentSourceHref.includes(unknown.job.id));
    assert.ok(hold.source.lineId && hold.source.orderId); assert.notEqual(sync.id, hold.id);
    assert.equal((await service().destination(owner, workspace.id, sync.id)).href, sync.currentSourceHref);
    const beforeStatus = (await fixture.sync.job(owner, workspace.id, unknown.job.id)).job.status;
    await service().detail(owner, workspace.id, sync.id); assert.equal((await fixture.sync.job(owner, workspace.id, unknown.job.id)).job.status, beforeStatus);
    const attempts = fixture.syncConnection.remote.attempts.length; await fixture.recoverSync(unknown.job.id); assert.equal(fixture.syncConnection.remote.attempts.length, attempts, "Readback confirms the lost write without sending it twice.");
    await service().reconcile(workspace.id);
    assert.equal((await service().detail(owner, workspace.id, sync.id)).alert.status, "resolved");
    assert.equal((await service().detail(owner, workspace.id, hold.id)).alert.status, "open");
  });

  await t.test("overdue decisions resolve only from the source decision and unknown email outcomes are not blindly resent", async () => {
    const overdue = source(await alerts(reviewer), `approval:${fixture.overdueApproval.id}`); assert.equal(overdue.source.ownerId, reviewer.id);
    await assert.rejects(service().detail(reviewer, workspace.id, laterAlert.id), denied);
    await fixture.approvals.decide(reviewer, workspace.id, fixture.overdueApproval.id, { titleVersion: 1, decision: "approved", reason: "Named reviewer accepts the exact fixture version." });
    await service().reconcile(workspace.id); assert.equal((await service().detail(owner, workspace.id, overdue.id)).alert.status, "resolved");
    unknownHoldDelivery = true;
    await service().savePreferences(owner, workspace.id, { emailTypes: ["fulfilment_hold"] });
    await service().reconcile(workspace.id); await service().processNotifications({ limit: 30 });
    const holdSends = sends.filter((message) => message.type === "fulfilment_hold").length; assert.ok(holdSends > 0);
    await service().processNotifications({ limit: 30 }); assert.equal(sends.filter((message) => message.type === "fulfilment_hold").length, holdSends);
    const hold = source(await alerts(), "readiness_hold:"); assert.ok((await service().detail(owner, workspace.id, hold.id)).deliveries.some((row) => row.status === "unknown"));
    await service().savePreferences(owner, workspace.id, { emailTypes: [] });
  });

  await t.test("a revoked member loses a queued send, direct alert and its destination while personal access survives", async () => {
    await service().savePreferences(operator, workspace.id, { emailTypes: ["render_failed"] }); await service().reconcile(workspace.id);
    const queued = await service().detail(owner, workspace.id, laterAlert.id); assert.ok(queued.deliveries.some((row) => row.recipientId === operator.id && row.status === "queued"));
    const before = sends.filter((message) => message.recipient.id === operator.id).length;
    await fixture.invitations.revoke(owner, workspace.id, operator.id);
    await service().processNotifications({ limit: 30 }); assert.equal(sends.filter((message) => message.recipient.id === operator.id).length, before);
    assert.ok((await service().detail(owner, workspace.id, laterAlert.id)).deliveries.some((row) => row.recipientId === operator.id && row.status === "suppressed"));
    await assert.rejects(service().list(operator, workspace.id), denied); await assert.rejects(service().detail(operator, workspace.id, laterAlert.id), denied); await assert.rejects(service().destination(operator, workspace.id, laterAlert.id), denied);
    assert.equal((await service().preferences(operator, fixture.personalWorkspace.id)).access.role, "owner");
    await assert.rejects(service().detail(stranger, fixture.foreignWorkspace.id, laterAlert.id), denied);
  });

  await t.test("confirmed connection loss uses its recovery screen and notification/audit/log text excludes private values", async () => {
    fixture.published.connection.setRevoked(true);
    await fixture.syncConnection.connection.check(owner, workspace.id, fixture.shopA.id);
    await service().reconcile(workspace.id);
    const connection = source(await alerts(), "etsy_connection:"); assert.equal(connection.type, "connection_expired"); assert.ok(connection.currentSourceHref.includes(`/shops/${fixture.shopA.id}/connections`)); assert.ok(connection.source.lastAttemptAt);
    assert.ok(!(await alerts(reviewer)).some((row) => row.type === "connection_expired"));
    const audit = await database.prisma.governanceAudit.findMany({ where: { workspaceId: workspace.id, action: { startsWith: "operational_" } } });
    const safe = JSON.stringify({ notifications: sends.map(({ subject, text, href }) => ({ subject, text, href })), logs, audit }, (_, value) => typeof value === "bigint" ? value.toString() : value);
    for (const value of privateValues) assert.ok(!safe.includes(value), `Operational notifications, audit and captured logs exclude ${value}.`);
    assert.equal(externalCalls, 0);
  });
});
