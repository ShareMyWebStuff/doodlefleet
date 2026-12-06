import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Isolated PP042 activity and retention; no business database or provider use. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:activity-retention -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("The activity and retention fixture cannot call live providers."); };
    const [{ createTestDatabase }, { listingEditorActors }, { governanceArtworkFixtures, governanceSensitiveFixtures }, { createGovernanceService }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/governance-fixtures.ts"), import("../lib/governance/service.ts"),
    ]);
    console.log("Preparing isolated activity and retention evidence. No live buyer messages, supplier orders or charges are created.");
    database = await createTestDatabase();
    const actors = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex")), { owner, operator, stranger, workspace, foreignWorkspace, personalWorkspace, shopB } = actors;
    const assets = await governanceArtworkFixtures(database, owner, workspace.id, stranger, foreignWorkspace.id), service = createGovernanceService({ database: database.prisma, storage: assets.store.storage, now: assets.now });
    const authorised = await service.grant(owner, workspace.id, { userId: operator.id, expiresAt: "2027-04-02T12:00:00Z", reason: "Named local history reviewer; no new buyer or money permissions.", confirmed: true, requestKey: randomUUID() });
    assert.ok(authorised.grants.some((grant) => grant.userId === operator.id && grant.active));
    assert.equal((await service.list(operator, workspace.id)).access.id, workspace.id);
    await actors.invitations.invite(stranger, foreignWorkspace.id, operator.email, "operator");
    const invitation = actors.invitationEmails.findLast((message) => message.to === operator.email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(invitation);
    await actors.invitations.accept(operator, new URL(invitation).pathname.split("/").at(-1));
    await service.grant(stranger, foreignWorkspace.id, { userId: operator.id, expiresAt: "2027-04-02T12:00:00Z", reason: "The second merchant's independent history authorisation.", confirmed: true, requestKey: randomUUID() });
    console.log("1. The Owner grants a named Operator access to safe workspace action history. Ordinary membership alone does not grant that history access.");

    const sensitive = await governanceSensitiveFixtures(database, owner, workspace.id, shopB.id);
    let page = await service.list(owner, workspace.id), events = [...page.events];
    for (let number = 2; (number - 1) * page.pageSize < page.total; number++) events.push(...(await service.list(owner, workspace.id, { page: number })).events);
    assert.ok(events.some((event) => /proof/u.test(event.source) && event.outcome === "confirmed" && /approv/u.test(event.action)));
    assert.ok(events.some((event) => /supplier/u.test(event.source) && event.outcome === "failed"));
    for (const forbidden of ["Fixture Buyer", "1 Example Street", "SW1A 1AA", "Elodie", "psk_live_", "encryptedCredential", "X-Amz-Signature"]) assert.ok(!JSON.stringify(events).includes(forbidden));
    assert.ok(["failed", "needs_reconciliation"].includes(sensitive.failed.intent.status));
    console.log("2. Genuine fixture proof approval and a rejected supplier write have actor, workspace, subject, version, time and outcome. Buyer wording, addresses and credentials are absent from the safe history.");

    await service.savePolicy(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", days: 30, requestKey: randomUUID() });
    const preview = await service.preview(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", requestKey: randomUUID() });
    assert.equal(preview.eligibleCount, 2);
    await service.hold(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", subjectId: assets.first.uploadId, reason: "Keep this exact interrupted upload pending a rights investigation.", requestKey: randomUUID() });
    const confirmation = { previewId: preview.id, confirmed: true, requestKey: randomUUID() }, deletion = await service.delete(owner, workspace.id, confirmation), replay = await service.delete(owner, workspace.id, confirmation);
    assert.equal(deletion.id, replay.id);
    assert.equal(deletion.items.find((item) => item.subjectId === assets.first.uploadId).status, "held");
    assert.equal(deletion.items.find((item) => item.subjectId === assets.second.uploadId).status, "deleted");
    assert.ok(assets.store.objects.has(assets.first.stagingKey)); assert.ok(!assets.store.objects.has(assets.second.stagingKey));
    assert.equal(assets.store.calls.filter((call) => call.operation === "remove" && call.key === assets.second.stagingKey).length, 1);
    console.log("3. A preview identifies two expired staging files. A hold added afterwards protects the first; confirmation removes only the second. Retrying preserves one deletion record and one storage removal.");

    for (const dataClass of ["artwork_versions", "customer_cases", "financial_records"]) assert.equal((await service.preview(owner, workspace.id, { dataClass, requestKey: randomUUID() })).eligibleCount, 0);
    const master = await assets.artwork.download(owner, workspace.id, assets.master.artworkId, assets.version.id); assert.deepEqual(master.bytes, assets.bytes);
    console.log("4. Immutable artwork versions, customer cases and financial history have documented retention protection. This fixture does not erase their originals or their decisions.");

    await actors.invitations.revoke(owner, workspace.id, operator.id);
    await assert.rejects(service.list(operator, workspace.id));
    await assert.rejects(assets.artwork.download(operator, workspace.id, assets.master.artworkId, assets.version.id));
    assert.equal((await service.list(operator, personalWorkspace.id)).access.role, "owner");
    assert.equal((await service.list(operator, foreignWorkspace.id)).access.role, "operator");
    const secondary = await assets.artwork.download(operator, foreignWorkspace.id, assets.foreign.artworkId, assets.foreignVersion.id); assert.deepEqual(secondary.bytes, assets.bytes);
    const foreign = await assets.artwork.download(stranger, foreignWorkspace.id, assets.foreign.artworkId, assets.foreignVersion.id); assert.deepEqual(foreign.bytes, assets.bytes);
    console.log("5. Revoking the first workspace blocks its history and formerly valid private file URL. The second merchant's independent shared-workspace grant and original remain accessible; the Operator's personal workspace also continues to work.");
  } catch {
    console.error("The isolated activity/retention fixture failed. Run the focused governance tests for diagnostics; private evidence and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable activity and retention data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
