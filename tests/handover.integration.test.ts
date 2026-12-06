import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createHandoverService } from "../lib/handover/service";
import type { HandoverDetail, HandoverManifest, HandoverPreview } from "../lib/handover/policy";
import { getDatabase } from "../lib/db";
import { createTestDatabase } from "./helpers/database";
import { handoverFixtures, handoverFileChecksum, readHandoverArchive } from "./helpers/handover-fixtures";
import { setFixtureHandoverService } from "./helpers/handover-runtime";
import type { ListingEditorIdentity } from "./helpers/listing-editor-fixtures";

register(new URL("./helpers/handover-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const denied = (error: unknown) => error instanceof Error && "status" in error && [400, 403, 404, 409, 410].includes(Number(error.status));
function closureInput(preview: HandoverPreview, ownerId: string) {
  return { previewFingerprint: preview.fingerprint, dispositions: preview.items.map((item) => ({ kind: item.kind, id: item.id, ownerId, disposition: "Transferred to the merchant owner for retained follow-up after service closure." })), connectionIds: preview.connections.map((connection) => connection.id), memberIds: preview.members.map((member) => member.id), confirmed: true, requestKey: randomUUID() };
}

test("PP043 selected exact-version handover, recipient download and recoverable closure preserve other workspaces", { timeout: 300_000 }, async (t) => {
  const database = await createTestDatabase(), secret = randomBytes(48).toString("hex"), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  let externalCalls = 0; globalThis.fetch = async () => { externalCalls++; throw new Error("The isolated handover fixture does not permit live external requests."); };
  const assets = await handoverFixtures(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, shopB } = assets;
  const stepCalls = new Map<string, number>(); let failSupplier = true;
  const service = createHandoverService({ database: database.prisma, storage: assets.store.storage, now: assets.now, beforeClosureStep: async (step) => {
    const key = `${step.kind}:${step.subjectId}`; stepCalls.set(key, (stepCalls.get(key) ?? 0) + 1);
    if (step.kind === "supplier" && failSupplier) { failSupplier = false; throw new Error("The fixture could not revoke the selected supplier credential on its first attempt."); }
  } });
  setFixtureHandoverService(service);
  const downloadRoute = await import("../app/api/handover/download/route");
  function downloadRequest(person: ListingEditorIdentity | null, token: string) { return new Request(`${baseURL}/api/handover/download?token=${encodeURIComponent(token)}`, { headers: person ? { cookie: person.cookie } : {} }); }
  let handover: HandoverDetail, token = "", preview: HandoverPreview, closeInput: ReturnType<typeof closureInput>;

  await t.test("only the Owner or an explicitly authorised active Operator can inspect and prepare handover", async () => {
    for (const actor of [operator, reviewer, stranger, admin]) await assert.rejects(service.review(actor, workspace.id), denied);
    await assert.rejects(service.review(owner, foreignWorkspace.id), denied);
    await service.grant(owner, workspace.id, { userId: operator.id, expiresAt: "2026-12-10T12:00:00Z", reason: "The owner explicitly delegates this workspace's handover and offboarding operation.", confirmed: true, requestKey: randomUUID() });
    const data = await service.review(operator, workspace.id); assert.equal(data.access.role, "operator"); assert.ok(data.cases.some((item) => item.id === assets.damaged.record.id)); assert.ok(data.versions.some((version) => version.id === assets.original.id)); assert.ok(data.versions.some((version) => version.id === assets.revised.id)); assert.ok(!data.versions.some((version) => version.id === assets.foreignVersion.id));
  });

  await t.test("concurrent export retains one package and its manifest matches only selected immutable bytes and workspace records", async () => {
    const input = { title: "CosyHousePrints agreed catalogue and damaged-print case", recipientId: owner.id, versionIds: [assets.original.id], caseIds: [assets.damaged.record.id], expiresHours: 24, confirmed: true, requestKey: randomUUID() };
    const results = await Promise.all([service.create(operator, workspace.id, input), service.create(operator, workspace.id, input)]);
    assert.ok(results[0].handover && results[1].handover); assert.equal(results[0].handover.id, results[1].handover.id); handover = results[0].handover; token = results.find((result) => result.downloadToken)?.downloadToken ?? ""; assert.ok(token);
    const response = await downloadRoute.GET(downloadRequest(owner, token)); assert.equal(response.status, 200); assert.match(response.headers.get("content-type") ?? "", /gzip/u); assert.match(response.headers.get("cache-control") ?? "", /private|no-store/u);
    const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(handoverFileChecksum(bytes), handover.sha256);
    const archive = readHandoverArchive(bytes), manifest = JSON.parse(archive.get("manifest.json")!.toString("utf8")) as HandoverManifest;
    assert.equal(manifest.format, "doodlefleet-handover-v1");
    assert.equal(manifest.workspaceId, workspace.id); assert.equal(manifest.recipientId, owner.id); assert.equal(manifest.handoverId, handover.id);
    assert.deepEqual(new Set(archive.keys()), new Set(["manifest.json", ...manifest.files.map((file) => file.path)]));
    for (const file of manifest.files) { const content = archive.get(file.path); assert.ok(content); assert.equal(content.length, file.byteSize); assert.equal(handoverFileChecksum(content), file.sha256); }
    const original = manifest.files.find((file) => file.versionId === assets.original.id); assert.ok(original); assert.deepEqual(archive.get(original.path), assets.store.objects.get(assets.original.objectKey));
    assert.ok(!manifest.files.some((file) => file.versionId === assets.revised.id || file.versionId === assets.foreignVersion.id)); assert.ok(manifest.records.some((row) => row.id === assets.damaged.record.id && row.path === "cases.json"));
    const json = [...archive].filter(([path]) => path.endsWith(".json")).map(([, value]) => value.toString("utf8")).join("\n");
    for (const forbidden of [foreignWorkspace.id, assets.foreignVersion.id, "Fixture Buyer", "1 Example Street", "Elodie", "psk_live_", "encryptedCredential", "encryptedTokens", "X-Amz-Signature"]) assert.ok(!json.includes(forbidden), `The agreed package must exclude ${forbidden}.`);
    await assert.rejects(service.create(owner, workspace.id, { ...input, requestKey: randomUUID(), versionIds: [assets.foreignVersion.id] }), denied);
  });

  await t.test("a verified recipient must explicitly use the bound session; opening or another actor cannot close or download the package", async () => {
    assert.equal((await downloadRoute.GET(downloadRequest(null, token))).status, 401);
    for (const person of [operator, reviewer, stranger, admin]) assert.ok([403, 404].includes((await downloadRoute.GET(downloadRequest(person, token))).status));
    await database.prisma.user.update({ where: { id: owner.id }, data: { emailVerified: false } });
    assert.ok([401, 403].includes((await downloadRoute.GET(downloadRequest(owner, token))).status));
    await database.prisma.user.update({ where: { id: owner.id }, data: { emailVerified: true } });
    const later = createHandoverService({ database: database.prisma, storage: assets.store.storage, now: () => new Date(assets.now().getTime() + 25 * 3_600_000) });
    await assert.rejects(later.download(owner, token), denied);
    const replaced = await service.issueLink(operator, workspace.id, handover.id, { expiresHours: 24, confirmed: true, requestKey: randomUUID() });
    assert.ok(replaced.downloadToken); assert.ok((await downloadRoute.GET(downloadRequest(owner, token))).status >= 400); token = replaced.downloadToken;
    assert.equal((await downloadRoute.GET(downloadRequest(owner, token))).status, 200);
    assert.equal((await service.detail(owner, workspace.id, handover.id)).status, "ready");
    assert.equal(await database.prisma.handoverClosure.count({ where: { workspaceId: workspace.id } }), 0);
  });

  await t.test("closing first expires the link and a failed credential revocation remains visible while queued work is fenced", async () => {
    const reviewed = await assets.fixture.supplierOrders.review(owner, workspace.id, assets.fixture.current.orderId); assert.equal(reviewed.eligible, true);
    await assets.fixture.supplierOrders.confirm(owner, workspace.id, assets.fixture.current.orderId, { fingerprint: reviewed.fingerprint, confirmed: true, requestKey: randomUUID() });
    const account = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } });
    const alreadyLoadedSession = await assets.fixture.credential.withSession(owner, workspace.id, shopB.id, { connectionId: account.id, generation: account.generation }, async (session) => session);
    const foreignExpected = { connectionId: assets.foreignAccount.id, generation: assets.foreignAccount.generation };
    await assets.foreignSession.withSession(stranger, foreignWorkspace.id, assets.foreignShop.id, foreignExpected, (session) => session.lookup({ externalReference: "PP-foreign-fixture-reference" }));
    preview = await service.closurePreview(operator, workspace.id, handover.id); closeInput = closureInput(preview, owner.id); assert.ok(preview.connections.some((connection) => connection.kind === "supplier")); assert.ok(preview.items.some((item) => item.kind === "case" && item.id === assets.damaged.record.id));
    await assert.rejects(service.close(operator, workspace.id, handover.id, { ...closeInput, dispositions: [] }), denied);
    handover = await service.close(operator, workspace.id, handover.id, closeInput); assert.equal(handover.status, "closing"); assert.ok(handover.closure?.steps.some((step) => step.kind === "supplier" && step.status === "failed"));
    assert.ok((await downloadRoute.GET(downloadRequest(owner, token))).status >= 400);
    const retained = await database.prisma.supplierAccountConnection.findUniqueOrThrow({ where: { id: account.id } }); assert.ok(retained.encryptedCredential, "The injected failure leaves the original credential in place, so the durable closure fence is independently tested.");
    const calls = assets.fixture.transport.calls.length;
    await assert.rejects(assets.fixture.credential.withSession(owner, workspace.id, shopB.id, { connectionId: account.id, generation: account.generation }, (session) => session.lookup({ externalReference: "PP-fixture-reference" })), denied);
    await assert.rejects(alreadyLoadedSession.lookup({ externalReference: "PP-already-loaded-fixture-reference" }), denied);
    assert.equal(assets.fixture.transport.calls.length, calls);
    await assets.fixture.worker().runOnce(); assert.equal(assets.fixture.transport.submissions.length, 0);
    const foreignCalls = assets.foreignTransport.calls.length; await assets.foreignSession.withSession(stranger, foreignWorkspace.id, assets.foreignShop.id, foreignExpected, (session) => session.lookup({ externalReference: "PP-foreign-fixture-reference" })); assert.equal(assets.foreignTransport.calls.length, foreignCalls + 1);
  });

  await t.test("retry completes the same closure once, keeps terminal steps and other workspace credentials, and removes the delegated actor", async () => {
    const before = new Map(stepCalls); const completed = await service.close(operator, workspace.id, handover.id, { ...closeInput, requestKey: randomUUID() });
    assert.equal(completed.status, "closed"); assert.equal(completed.closure?.id, handover.closure?.id); assert.ok(completed.closure?.steps.every((step) => step.status === "completed"));
    for (const [key, count] of before) if (!key.startsWith("supplier:")) assert.equal(stepCalls.get(key), count);
    assert.equal(await database.prisma.handoverClosure.count({ where: { workspaceId: workspace.id } }), 1);
    const originalClosure = completed.closure!.id, repeats = await service.close(owner, workspace.id, handover.id, { ...closeInput, requestKey: randomUUID() }); assert.equal(repeats.closure?.id, originalClosure);
    const completedAudits = await database.prisma.governanceAudit.findMany({ where: { workspaceId: workspace.id, subjectId: originalClosure, action: "handover_closure_completed" } }); assert.equal(completedAudits.length, 1);
    await assert.rejects(service.review(operator, workspace.id), denied); assert.equal((await service.review(operator, assets.personalWorkspace.id)).access.role, "owner");
    const accounts = await database.prisma.supplierAccountConnection.findMany({ where: { workspaceId: { in: [workspace.id, foreignWorkspace.id] } } }); assert.ok(accounts.filter((row) => row.workspaceId === workspace.id).every((row) => row.status === "disconnected" && !row.encryptedCredential)); assert.ok(accounts.some((row) => row.workspaceId === foreignWorkspace.id && row.status === "connected" && row.encryptedCredential));
    assert.ok((await downloadRoute.GET(downloadRequest(owner, token))).status >= 400); assert.equal(externalCalls, 0);
  });
});
