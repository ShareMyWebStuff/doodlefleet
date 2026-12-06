import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Genuine source-workflow fixtures with a captured transactional adapter.
 * This command owns and removes its local database; it cannot send live mail. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((value) => value !== "--smoke")) { console.error("Usage: npm run demo:operational-alerts -- [--smoke]"); process.exitCode = 1; return; }
  let database; const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live providers are disabled in this isolated operational alert fixture."); };
    const [{ createTestDatabase }, { operationalAlertFixtures }, { createOperationalAlertService }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/operational-alerts-fixtures.ts"), import("../lib/operational-alerts/service.ts")]);
    console.log("Preparing a disposable workspace with genuine render jobs, Etsy sync evidence and private order-line holds. Notifications stay in a local capture adapter.");
    database = await createTestDatabase(); const fixture = await operationalAlertFixtures(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex"));
    const { owner, operator, workspace } = fixture, deliveries = []; let failOwner = false;
    const service = () => createOperationalAlertService({ database: database.prisma, now: fixture.now, baseURL: "https://doodlefleet.example.test", notificationAdapter: { async send(message) { deliveries.push(message); return { outcome: failOwner && message.recipient.id === owner.id ? "failed" : "sent" }; } } });
    await service().savePreferences(operator, workspace.id, { emailTypes: ["render_failed"] });
    const failed = await fixture.failRender();
    for (let replay = 0; replay < 3; replay++) await service().reconcile(workspace.id);
    const first = (await service().list(operator, workspace.id)).records.find((row) => row.source.sourceKey === `render:${failed.items[0].id}`); assert.ok(first); assert.equal(first.source.ownerId, operator.id);
    await service().processNotifications({ limit: 20 }); await service().processNotifications({ limit: 20 });
    assert.equal(deliveries.filter((message) => message.alertId === first.id && message.recipient.id === operator.id).length, 1);
    console.log("1. Replayed a failed render three times across fresh worker instances: one open occurrence, the requesting Operator, an exact recovery link and one opted-in email.");
    await fixture.recoverRender(failed); await service().reconcile(workspace.id); assert.equal((await service().detail(operator, workspace.id, first.id)).alert.status, "open");
    assert.equal((await fixture.renderWorker().runOnce()).completed, 1); await service().reconcile(workspace.id); assert.equal((await service().detail(operator, workspace.id, first.id)).alert.status, "resolved");
    await service().savePreferences(operator, workspace.id, { emailTypes: [] }); const next = await fixture.failRender(1024); await service().reconcile(workspace.id);
    const second = (await service().list(operator, workspace.id)).records.find((row) => row.source.sourceKey === `render:${next.items[0].id}`); assert.ok(second); assert.notEqual(first.id, second.id);
    await service().processNotifications({ limit: 20 }); assert.equal(deliveries.filter((message) => message.recipient.id === operator.id).length, 1);
    console.log("2. Retrying kept the first occurrence until the file really recovered. A later failed output raised a fresh alert; opting out suppressed email while the issue remained in-app.");
    const unknown = await fixture.unknownSync(); await service().reconcile(workspace.id); const records = (await service().list(owner, workspace.id)).records;
    const sync = records.find((row) => row.source.sourceKey === `etsy_sync:${unknown.job.id}`), hold = records.find((row) => row.source.sourceKey.startsWith("readiness_hold:")); assert.ok(sync && hold); assert.match(sync.actionLabel, /check etsy outcome/iu);
    await fixture.recoverSync(unknown.job.id); await service().reconcile(workspace.id); assert.equal((await service().detail(owner, workspace.id, sync.id)).alert.status, "resolved"); assert.equal((await service().detail(owner, workspace.id, hold.id)).alert.status, "open");
    console.log("3. An uncertain Etsy write offered Check Etsy outcome. Confirming its saved remote result resolved only that alert; the independent order-line hold stayed open.");
    failOwner = true; await service().savePreferences(owner, workspace.id, { emailTypes: ["render_failed"] }); await service().reconcile(workspace.id); await service().processNotifications({ limit: 20 });
    const detail = await service().detail(owner, workspace.id, second.id); assert.equal(detail.alert.status, "open"); assert.ok(detail.deliveries.some((row) => row.recipientId === owner.id && row.status === "failed"));
    console.log("4. A fixture email failed. Jobs and alerts still showed the failed render and a separate failed-delivery outcome.");
    failOwner = false; await service().savePreferences(owner, workspace.id, { emailTypes: [] }); await service().savePreferences(operator, workspace.id, { emailTypes: ["render_failed"] }); await service().reconcile(workspace.id);
    const before = deliveries.filter((message) => message.recipient.id === operator.id).length; await fixture.invitations.revoke(owner, workspace.id, operator.id); await service().processNotifications({ limit: 20 });
    assert.equal(deliveries.filter((message) => message.recipient.id === operator.id).length, before); await assert.rejects(service().destination(operator, workspace.id, second.id)); assert.equal((await service().preferences(operator, fixture.personalWorkspace.id)).access.role, "owner");
    console.log("5. Revoking the Operator after queuing suppressed the send and denied the old alert link. Their personal workspace remained available. No live email, buyer message or marketplace write was made.");
  } catch { console.error("The isolated operational-alert fixture failed. Run the focused tests for diagnostics; credentials, buyer values and private message bodies are not printed."); process.exitCode = 1; }
  finally { globalThis.fetch = previousFetch; await database?.close(); console.log("Disposable operational-alert data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The operational-alert fixture could not finish cleanup; inspect local test database processes."); process.exitCode = 1; });
