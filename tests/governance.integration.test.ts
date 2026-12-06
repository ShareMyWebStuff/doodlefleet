import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createGovernanceService } from "../lib/governance/service";
import { ArtworkStorageError } from "../lib/artwork/storage";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { governanceArtworkFixtures, governanceSensitiveFixtures } from "./helpers/governance-fixtures";
import { setFixtureGovernanceService } from "./helpers/governance-runtime";
import { setFixtureArtworkService } from "./helpers/artwork-runtime";

register(new URL("./helpers/governance-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const denied = (error: unknown) => error instanceof Error && "status" in error && [403, 404].includes(Number(error.status));

test("PP042 current authority, safe activity and held retention remain independent of private buyer evidence", { timeout: 300_000 }, async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopB } = actors;
  let liveCalls = 0; globalThis.fetch = async () => { liveCalls++; throw new Error("The isolated activity fixture cannot call a live provider."); };
  const assets = await governanceArtworkFixtures(database, owner, workspace.id, stranger, foreignWorkspace.id), service = createGovernanceService({ database: database.prisma, storage: assets.store.storage, now: assets.now });
  setFixtureGovernanceService(service); setFixtureArtworkService(assets.artwork);
  const activityRoute = await import("../app/api/workspaces/[workspaceId]/activity/route"), eventRoute = await import("../app/api/workspaces/[workspaceId]/activity/events/[eventKey]/route"), fileRoute = await import("../app/api/workspaces/[workspaceId]/artworks/[artworkId]/versions/[versionId]/file/route");
  const context = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) });
  function request(person: ListingEditorIdentity | null, path = `/api/workspaces/${workspace.id}/activity`) { return new Request(baseURL + path, { headers: person ? { cookie: person.cookie } : {} }); }
  async function allEvents() { const first = await service.list(owner, workspace.id), events = [...first.events]; for (let page = 2; (page - 1) * first.pageSize < first.total; page++) events.push(...(await service.list(owner, workspace.id, { page })).events); return events; }
  let operatorGrant = "", secondaryGrant = "", retainedEvent = "";

  await t.test("only the owner or a currently authorised member can read workspace history", async () => {
    assert.equal((await activityRoute.GET(request(null), context())).status, 401);
    for (const person of [operator, reviewer, stranger, admin]) assert.equal((await activityRoute.GET(request(person), context())).status, 403);
    await assert.rejects(service.list(owner, foreignWorkspace.id), denied);
    const granted = await service.grant(owner, workspace.id, { userId: operator.id, expiresAt: "2027-04-02T12:00:00Z", reason: "The named Operator can inspect this workspace's safe action history.", confirmed: true, requestKey: randomUUID() });
    const grant = granted.grants.find((row) => row.userId === operator.id && row.active); assert.ok(grant); operatorGrant = grant.id;
    await actors.invitations.invite(stranger, foreignWorkspace.id, operator.email, "operator");
    const invitation = actors.invitationEmails.findLast((message) => message.to === operator.email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(invitation);
    await actors.invitations.accept(operator, new URL(invitation).pathname.split("/").at(-1)!);
    const secondary = await service.grant(stranger, foreignWorkspace.id, { userId: operator.id, expiresAt: "2027-04-02T12:00:00Z", reason: "A separate merchant independently authorises this Operator's safe history reading.", confirmed: true, requestKey: randomUUID() });
    const retainedGrant = secondary.grants.find((row) => row.userId === operator.id && row.active); assert.ok(retainedGrant); secondaryGrant = retainedGrant.id;
    assert.equal((await activityRoute.GET(request(operator), context())).status, 200);
    assert.ok((await service.list(operator, workspace.id)).events.length > 0);
    await assert.rejects(service.retention(operator, workspace.id), denied);
  });

  await t.test("genuine proof consent and failed supplier writes retain actor, subject, version, time and outcome without buyer data or secrets", async () => {
    const captured: string[] = [], old = { log: console.log, warn: console.warn, error: console.error };
    let sensitive: Awaited<ReturnType<typeof governanceSensitiveFixtures>>;
    try {
      for (const method of ["log", "warn", "error"] as const) console[method] = (...values: unknown[]) => { captured.push(values.map((value) => typeof value === "string" ? value : JSON.stringify(value)).join(" ")); };
      sensitive = await governanceSensitiveFixtures(database, owner, workspace.id, shopB.id);
    } finally { Object.assign(console, old); }
    const events = await allEvents();
    const proof = events.find((event) => /proof/u.test(event.source) && event.outcome === "confirmed" && /approv/u.test(event.action)); assert.ok(proof, "An actual buyer decision must be visible as a confirmed proof action.");
    assert.notEqual(proof.actorId, owner.id, "The buyer decision must not be attributed to the merchant who shared its link.");
    assert.ok([sensitive.fixture.current.version.id, String(sensitive.fixture.current.version.number)].includes(proof.version!));
    const supplier = events.find((event) => /supplier/u.test(event.source) && event.outcome === "failed"); assert.ok(supplier, "A rejected local supplier write must retain its failed outcome.");
    assert.ok(events.some((event) => event.source === "supplier_submission" && event.outcome === "requested"), "A queued request is separate from its later outcome.");
    assert.ok(events.some((event) => event.source === "supplier_submission" && event.outcome === "unknown"), "The unresolved remote result is distinct from the rejected write attempt.");
    assert.equal(supplier.actorId, owner.id); assert.ok(supplier.version);
    for (const event of [proof, supplier]) { assert.equal(event.workspaceId, workspace.id); assert.ok(event.actorId); assert.ok(event.actorName); assert.ok(event.subjectType); assert.ok(event.subjectId); assert.ok(Number.isFinite(new Date(event.createdAt).getTime())); }
    retainedEvent = supplier.key;
    const detail = await service.detail(operator, workspace.id, retainedEvent); assert.equal(detail.event.id, supplier.id);
    const encoded = await service.detail(operator, workspace.id, encodeURIComponent(retainedEvent)); assert.equal(encoded.event.id, supplier.id);
    for (const invalid of [encodeURIComponent(encodeURIComponent(retainedEvent)), retainedEvent + "%2Fextra", retainedEvent + "%ZZ"]) await assert.rejects(service.detail(operator, workspace.id, invalid), denied);
    const safe = JSON.stringify({ events, detail }), logs = captured.join("\n");
    for (const forbidden of ["Fixture Buyer", "1 Example Street", "SW1A 1AA", "Elodie", "Élodie", "psk_live_", "encryptedCredential", "X-Amz-Signature", "productionReference", "supplierEncryptionKey"]) { assert.ok(!safe.includes(forbidden), `Activity must omit ${forbidden}.`); assert.ok(!logs.includes(forbidden), `Captured logs must omit ${forbidden}.`); }
  });

  await t.test("retention confirmation rechecks a hold added after preview and retries do not delete an object twice", async () => {
    await service.savePolicy(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", days: 30, requestKey: randomUUID() });
    const preview = await service.preview(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", requestKey: randomUUID() });
    assert.deepEqual(new Set(preview.candidates.filter((row) => row.eligible).map((row) => row.subjectId)), new Set([assets.first.uploadId, assets.second.uploadId]));
    await service.hold(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", subjectId: assets.first.uploadId, reason: "Retain this exact interrupted upload while its contractual ownership is checked.", requestKey: randomUUID() });
    const input = { previewId: preview.id, confirmed: true, requestKey: randomUUID() }, deleted = await service.delete(owner, workspace.id, input);
    assert.equal(deleted.items.find((row) => row.subjectId === assets.first.uploadId)?.status, "held");
    assert.equal(deleted.items.find((row) => row.subjectId === assets.second.uploadId)?.status, "deleted");
    assert.ok(assets.store.objects.has(assets.first.stagingKey)); assert.ok(!assets.store.objects.has(assets.second.stagingKey));
    const retry = await service.delete(owner, workspace.id, input); assert.equal(retry.id, deleted.id);
    assert.equal(assets.store.calls.filter((call) => call.operation === "remove" && call.key === assets.second.stagingKey).length, 1);
    assert.equal(assets.store.calls.filter((call) => call.operation === "remove" && call.key === assets.first.stagingKey).length, 0);
    const master = await assets.artwork.download(owner, workspace.id, assets.master.artworkId, assets.version.id); assert.deepEqual(master.bytes, assets.bytes);
    await assert.rejects(service.hold(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", subjectId: assets.foreign.uploadId, reason: "Attempt to affect another workspace.", requestKey: randomUUID() }), denied);
  });

  await t.test("protected originals and financial history receive documented holds rather than deletion", async () => {
    for (const dataClass of ["artwork_versions", "customer_cases", "financial_records"] as const) {
      const preview = await service.preview(owner, workspace.id, { dataClass, requestKey: randomUUID() });
      assert.equal(preview.eligibleCount, 0); assert.ok(preview.candidates.every((row) => !row.eligible && row.reason));
    }
    await assert.rejects(service.preview(operator, workspace.id, { dataClass: "abandoned_artwork_uploads", requestKey: randomUUID() }), denied);
    const protectedBytes = await assets.artwork.download(stranger, foreignWorkspace.id, assets.foreign.artworkId, assets.foreignVersion.id); assert.deepEqual(protectedBytes.bytes, assets.bytes);
  });

  await t.test("the database rejects forged audit inserts and preserves recorded actor, version and outcome against update or deletion", async () => {
    const before = await database.prisma.governanceAudit.findFirstOrThrow({ where: { workspaceId: workspace.id }, orderBy: { sequence: "asc" } });
    await assert.rejects(database.prisma.governanceAudit.update({ where: { id: before.id }, data: { actorName: "Replacement actor", outcome: "confirmed" } }));
    await assert.rejects(database.prisma.governanceAudit.delete({ where: { id: before.id } }));
    await assert.rejects(database.prisma.governanceAudit.create({ data: { workspaceId: workspace.id, actorId: owner.id, actorName: "Claimed actor without a server context", action: "forged_action", subjectType: "artwork", subjectId: assets.master.artworkId, version: assets.version.id, outcome: "confirmed", createdAt: assets.now() } }));
    assert.deepEqual(await database.prisma.governanceAudit.findUniqueOrThrow({ where: { id: before.id } }), before);
  });

  await t.test("a failed storage removal stays visible and retry completes the same run without repeating a successful item", async () => {
    assets.setTime("2026-01-02T12:00:00Z");
    const uploads: { uploadId: string; key: string }[] = [];
    for (const title of ["Retry fixture first", "Retry fixture second"]) {
      const pending = await assets.artwork.beginUpload(owner, workspace.id, { title, requestKey: randomUUID(), filename: title + ".png", contentType: "image/png", byteSize: assets.bytes.length });
      uploads.push({ uploadId: pending.uploadId, key: assets.store.upload(pending.upload.url, assets.bytes) });
    }
    assets.setTime("2027-04-01T12:00:00Z");
    const preview = await service.preview(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", requestKey: randomUUID() });
    assert.deepEqual(new Set(preview.candidates.filter((row) => row.eligible).map((row) => row.subjectId)), new Set(uploads.map((row) => row.uploadId)));
    const originalRemove = assets.store.storage.remove, attempts = new Map<string, number>(); let failOnce = true;
    assets.store.storage.remove = async (key: string) => {
      attempts.set(key, (attempts.get(key) ?? 0) + 1);
      if (key === uploads[0].key && failOnce) { failOnce = false; throw new ArtworkStorageError("unavailable"); }
      return originalRemove(key);
    };
    try {
      const failed = await service.delete(owner, workspace.id, { previewId: preview.id, confirmed: true, requestKey: randomUUID() });
      assert.equal(failed.status, "failed");
      assert.equal(failed.items.find((row) => row.subjectId === uploads[0].uploadId)?.status, "failed");
      assert.equal(failed.items.find((row) => row.subjectId === uploads[1].uploadId)?.status, "deleted");
      assert.ok(assets.store.objects.has(uploads[0].key)); assert.ok(!assets.store.objects.has(uploads[1].key));
      const retry = await service.delete(owner, workspace.id, { previewId: preview.id, confirmed: true, requestKey: randomUUID() });
      assert.equal(retry.id, failed.id); assert.equal(retry.status, "completed");
      assert.equal(attempts.get(uploads[0].key), 2); assert.equal(attempts.get(uploads[1].key), 1);
      const repeats = await Promise.all([1, 2].map(() => service.delete(owner, workspace.id, { previewId: preview.id, confirmed: true, requestKey: randomUUID() })));
      assert.ok(repeats.every((run) => run.id === failed.id));
      assert.equal(attempts.get(uploads[0].key), 2); assert.equal(attempts.get(uploads[1].key), 1);
      assert.equal((await service.retention(owner, workspace.id)).deletions.filter((run) => run.previewId === preview.id).length, 1);
    } finally { assets.store.storage.remove = originalRemove; }
  });

  await t.test("grant revocation and membership revocation deny an open event and the same private file URL while other workspaces keep working", async () => {
    const fileContext = { params: Promise.resolve({ workspaceId: workspace.id, artworkId: assets.master.artworkId, versionId: assets.version.id }) }, filePath = `/api/workspaces/${workspace.id}/artworks/${assets.master.artworkId}/versions/${assets.version.id}/file`;
    assert.equal((await fileRoute.GET(request(operator, filePath), fileContext)).status, 200);
    await service.revoke(owner, workspace.id, { grantId: operatorGrant, reason: "This history delegation has ended.", requestKey: randomUUID() });
    assert.equal((await activityRoute.GET(request(operator), context())).status, 403);
    const eventContext = { params: Promise.resolve({ workspaceId: workspace.id, eventKey: retainedEvent }) };
    assert.equal((await eventRoute.GET(request(operator), eventContext)).status, 403);
    await service.grant(owner, workspace.id, { userId: operator.id, expiresAt: "2027-04-02T12:00:00Z", reason: "Fresh named history authorisation before the workspace membership ends.", confirmed: true, requestKey: randomUUID() });
    await actors.invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await activityRoute.GET(request(operator), context())).status, 403); assert.equal((await eventRoute.GET(request(operator), eventContext)).status, 403);
    assert.equal((await fileRoute.GET(request(operator, filePath), fileContext)).status, 403);
    assert.equal((await service.list(operator, personalWorkspace.id)).access.role, "owner");
    const secondaryHistory = await service.list(operator, foreignWorkspace.id); assert.equal(secondaryHistory.access.role, "operator");
    const secondaryPermissions = await service.list(stranger, foreignWorkspace.id); assert.equal(secondaryPermissions.grants.find((grant) => grant.id === secondaryGrant)?.active, true);
    const foreignContext = { params: Promise.resolve({ workspaceId: foreignWorkspace.id, artworkId: assets.foreign.artworkId, versionId: assets.foreignVersion.id }) }, foreignPath = `/api/workspaces/${foreignWorkspace.id}/artworks/${assets.foreign.artworkId}/versions/${assets.foreignVersion.id}/file`;
    assert.equal((await fileRoute.GET(request(operator, foreignPath), foreignContext)).status, 200);
    const foreign = await assets.artwork.download(stranger, foreignWorkspace.id, assets.foreign.artworkId, assets.foreignVersion.id); assert.deepEqual(foreign.bytes, assets.bytes);
    assert.equal(liveCalls, 0);
  });
});
