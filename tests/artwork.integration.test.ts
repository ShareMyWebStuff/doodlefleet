import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import sharp from "sharp";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createArtworkService } from "../lib/artwork/service";
import { ArtworkStorageError, type ArtworkStorage } from "../lib/artwork/storage";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createBriefService } from "../lib/workspaces/briefs";
import { createTestDatabase } from "./helpers/database";
import { setFixtureArtworkService } from "./helpers/artwork-runtime";

register(new URL("./helpers/artwork-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string };
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("PP-013 additive migration preserves genuine PP-012 shop proof, consent, audits, drafts and brand records", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202070000_etsy_verified_connections" });
  t.after(() => database.close());
  await database.pool.query("INSERT INTO \"user\" (id,name,email,role,\"emailVerified\") VALUES ('legacy-artwork-owner','Existing merchant','legacy-artwork-owner@example.test','seller',true)");
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-artwork-workspace','legacy-artwork-owner','Existing CosyHousePrints')");
  await database.pool.query("INSERT INTO shops (id,owner_id,workspace_id,name) VALUES ('legacy-artwork-shop','legacy-artwork-owner','legacy-artwork-workspace','CosyHousePrints')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('legacy-artwork-draft','legacy-artwork-owner','legacy-artwork-workspace','T-Rex nursery print')");
  await database.pool.query("INSERT INTO brand_briefs (id,workspace_id,title,content) VALUES ('legacy-artwork-brief','legacy-artwork-workspace','CosyHousePrints direction','{\"palette\":\"Warm terracotta\"}'::jsonb)");
  await database.pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id,status) VALUES ('legacy-artwork-connection','legacy-artwork-owner','legacy-artwork-workspace','legacy-artwork-shop','etsy','10101','connected')");
  await database.pool.query("INSERT INTO etsy_shop_connections (shop_id,workspace_id,connection_id,verified_shop_id,verified_shop_name,etsy_user_id,app_fingerprint,status,encrypted_tokens,last_successful_check,last_check_at,created_at,updated_at) VALUES ('legacy-artwork-shop','legacy-artwork-workspace','legacy-artwork-connection','10101','CosyHousePrints','424242',$1,'connected','v1.fixture.encrypted.credentials','2026-11-29T10:03:00.123456Z','2026-11-29T10:03:00.123456Z','2026-11-29T10:00:00.123456Z','2026-11-29T10:03:00.123456Z')", ["a".repeat(64)]);
  await database.pool.query("INSERT INTO etsy_oauth_attempts (id,shop_id,workspace_id,actor_id,session_hash,state_hash,app_fingerprint,generation,status,expires_at,created_at) VALUES ($1,'legacy-artwork-shop','legacy-artwork-workspace','legacy-artwork-owner',$2,$3,$4,1,'bound','2026-11-29T10:10:00.123456Z','2026-11-29T10:00:00.123456Z')", [randomUUID(), "b".repeat(64), "c".repeat(64), "a".repeat(64)]);
  await database.pool.query("INSERT INTO etsy_connection_events (id,shop_id,workspace_id,actor_id,actor_name,event,details,created_at) VALUES ('legacy-artwork-event','legacy-artwork-shop','legacy-artwork-workspace','legacy-artwork-owner','Existing merchant','connected','{\"shopId\":\"10101\"}'::jsonb,'2026-11-29T10:03:00.123456Z')");
  const tables = ["user", "workspaces", "shops", "listings", "brand_briefs", "marketplace_connections", "etsy_shop_connections", "etsy_oauth_attempts", "etsy_connection_events"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  await database.migrate();
  assert.deepEqual((await database.pool.query("SELECT operational_alerts_checked_at FROM workspaces WHERE id=$1", ["legacy-artwork-workspace"])).rows, [{ operational_alerts_checked_at: null }], "The additive alert scan metadata must start unset on an existing workspace.");
  assert.deepEqual(await records(), before);
  await database.migrate();
  assert.deepEqual(await records(), before, "Replaying deployment must not replace any merchant or provider records.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, { key: string; contentType: string; byteSize: number }>();
  const calls: { operation: string; key: string }[] = [];
  let failWrite = false;
  let loseWriteResponse = false;
  let readGate: { entered(): void; wait: Promise<void> } | null = null;
  const storage: ArtworkStorage = {
    async signUpload(input) {
      const url = "https://private-r2.example.test/" + randomUUID() + "?X-Amz-Signature=fixture-private-capability";
      uploads.set(url, input); calls.push({ operation: "sign", key: input.key });
      return { url, headers: { "Content-Type": input.contentType } };
    },
    async read(key) {
      calls.push({ operation: "read", key });
      if (readGate) { const current = readGate; readGate = null; current.entered(); await current.wait; }
      const bytes = objects.get(key);
      if (!bytes) throw new ArtworkStorageError("missing");
      return Buffer.from(bytes);
    },
    async writeImmutable({ key, bytes }) {
      calls.push({ operation: "write", key });
      if (failWrite) { failWrite = false; throw new Error("Fixture private provider failure."); }
      if (objects.has(key)) throw new ArtworkStorageError("conflict");
      objects.set(key, Buffer.from(bytes));
      if (loseWriteResponse) { loseWriteResponse = false; throw new Error("Fixture response lost after successful private write."); }
    },
    async remove(key) { calls.push({ operation: "remove", key }); objects.delete(key); },
  };
  return {
    storage, objects, uploads, calls,
    upload(url: string, bytes: Buffer) { const entry = uploads.get(url); assert.ok(entry, "Only issued staging capabilities may receive bytes."); objects.set(entry.key, Buffer.from(bytes)); return entry.key; },
    failNextWrite() { failWrite = true; },
    loseNextWriteResponse() { loseWriteResponse = true; },
    blockRead() { let entered!: () => void; let release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }); const wait = new Promise<void>((resolve) => { release = resolve; }); readGate = { entered, wait }; return { started, release }; },
  };
}

test("PP-013 private masters retain exact version bytes and rights while every operation rechecks the workspace grant", async (t) => {
  const database = await createTestDatabase();
  const environmentKeys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previousEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => {
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(previousEnvironment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  const verificationEmails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { verificationEmails.push(message); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
  let accountNumber = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++accountNumber);
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "ArtworkFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link, "Verification messages must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; "); assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const owner = await identity("artwork-owner"); const operator = await identity("artwork-operator"); const reviewer = await identity("artwork-reviewer"); const other = await identity("artwork-other"); const admin = await identity("artwork-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const otherWorkspace = await resolvePersonalWorkspace(database.prisma, other); const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  async function grant(person: Identity, role: "operator" | "reviewer") {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link);
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  await grant(operator, "operator"); await grant(reviewer, "reviewer");
  const store = memoryStorage();
  let clock = new Date("2026-12-01T13:00:00Z");
  const service = createArtworkService({ database: database.prisma, storage: store.storage, now: () => clock });
  setFixtureArtworkService(service);
  const briefs = createBriefService({ database: database.prisma });
  const brief = await briefs.create(owner, workspace.id, { title: "CosyHousePrints nursery range" });
  const otherBrief = await briefs.create(other, otherWorkspace.id, { title: "Private other merchant brief" });
  const original = await sharp({ create: { width: 7200, height: 9000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg width="400" height="400"><path d="M30 300V150L150 40h180v110H180v70h95v80H150v65H30z" fill="#ce8b60"/><circle cx="270" cy="75" r="9"/></svg>'), left: 3400, top: 4200 }]).png({ compressionLevel: 9 }).toBuffer();
  const revised = await sharp({ create: { width: 480, height: 600, channels: 4, background: { r: 210, g: 142, b: 95, alpha: 0.5 } } }).png().toBuffer();
  const rights = { holder: "CosyHousePrints merchant", basis: "Original illustration owned by merchant", permittedUses: "UK Etsy physical nursery prints and shop branding", exclusivity: "Exclusive to CosyHousePrints", merchantInvolvement: "Merchant drew the T-Rex and selected the warm palette", aiDisclosure: "No AI generation used", productionDisclosure: "Printed by the named print partner", reference: "Brand palette and original sketch reference", referenceUrl: "https://brand.example.test/cosyhouse/trex", briefId: brief.id };
  let firstUpload!: Awaited<ReturnType<typeof service.beginUpload>>;
  let firstVersion!: Awaited<ReturnType<typeof service.completeUpload>>;
  let firstStagingKey = "";
  let secondVersion!: Awaited<ReturnType<typeof service.completeUpload>>;
  const request = (person: Identity | null, path: string, method = "GET", body?: unknown, origin = baseURL) => new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const collectionRoute = await import("../app/api/workspaces/[workspaceId]/artworks/route");
  const artworkRoute = await import("../app/api/workspaces/[workspaceId]/artworks/[artworkId]/route");
  const fileRoute = await import("../app/api/workspaces/[workspaceId]/artworks/[artworkId]/versions/[versionId]/file/route");
  const completeRoute = await import("../app/api/workspaces/[workspaceId]/artworks/[artworkId]/uploads/[uploadId]/complete/route");
  const rightsRoute = await import("../app/api/workspaces/[workspaceId]/artworks/[artworkId]/versions/[versionId]/rights/route");
  const collectionPath = `/api/workspaces/${workspace.id}/artworks`;

  await t.test("real API guards deny anonymous, ungranted Admin, Reviewer and other-merchant access before issuing an upload capability", async () => {
    assert.equal((await collectionRoute.GET(request(null, collectionPath), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 401);
    for (const actor of [reviewer, other, admin]) {
      assert.equal((await collectionRoute.GET(request(actor, collectionPath), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
      assert.equal((await collectionRoute.POST(request(actor, collectionPath, "POST", { title: "No grant", requestKey: randomUUID(), filename: "private.png", contentType: "image/png", byteSize: original.length }), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
    }
    assert.equal(store.uploads.size, 0);
    assert.equal((await collectionRoute.POST(request(owner, collectionPath, "POST", {}, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
  });

  await t.test("an authorised Operator receives only a short-lived staging capability and interrupted uploads remain visible and idempotent", async () => {
    const input = { requestKey: randomUUID(), title: "T-Rex transparent nursery master", filename: "T-Rex-master.png", contentType: "image/png", byteSize: original.length };
    firstUpload = await service.beginUpload(operator, workspace.id, input);
    assert.ok(firstUpload.upload.url); assert.equal(firstUpload.expiresAt.getTime() - clock.getTime(), 600_000);
    const duplicate = await service.beginUpload(operator, workspace.id, input);
    assert.equal(duplicate.artworkId, firstUpload.artworkId); assert.equal(duplicate.uploadId, firstUpload.uploadId); assert.equal(duplicate.versionId, firstUpload.versionId);
    let detail = await service.get(owner, workspace.id, firstUpload.artworkId);
    assert.equal(detail.versions.length, 0); assert.equal(detail.uploads.length, 1);
    await assert.rejects(service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: firstUpload.uploadId }), statusError(409));
    detail = await service.get(owner, workspace.id, firstUpload.artworkId);
    assert.equal(detail.versions.length, 0); assert.equal(detail.uploads.length, 1);
    firstStagingKey = store.upload(firstUpload.upload.url, original);
  });

  await t.test("completion verifies the retained 7200 by 9000 master, binds authenticated provenance and completes concurrent retries once", async () => {
    const results = await Promise.allSettled([service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: firstUpload.uploadId }), service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: firstUpload.uploadId })]);
    const successful = results.filter((result) => result.status === "fulfilled"); assert.ok(successful.length >= 1);
    for (const result of results) if (result.status === "rejected") assert.ok(statusError(409)(result.reason));
    firstVersion = await service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: firstUpload.uploadId });
    assert.equal(firstVersion.id, firstUpload.versionId); assert.equal(firstVersion.width, 7200); assert.equal(firstVersion.height, 9000); assert.equal(firstVersion.hasAlpha, true);
    assert.equal(firstVersion.byteSize, original.length); assert.equal(firstVersion.sha256, sha(original)); assert.equal(firstVersion.filename, "T-Rex-master.png"); assert.equal(firstVersion.contentType, "image/png"); assert.equal(firstVersion.uploader.id, operator.id);
    const detail = await service.get(owner, workspace.id, firstUpload.artworkId); assert.equal(detail.versions.length, 1); assert.equal(detail.versions[0].id, firstVersion.id);
    assert.equal(store.calls.filter((call) => call.operation === "write").length, 1);
    assert.doesNotMatch(JSON.stringify(detail), /X-Amz-Signature|private-r2\.example|staging\/|masters\//u);
  });

  await t.test("rights can remain incomplete after upload, then preserve a reviewed per-version snapshot and an actual workspace brand reference", async () => {
    assert.equal(firstVersion.rights, null);
    await service.saveRights(operator, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 0, rights: { holder: rights.holder, briefId: brief.id } });
    let detail = await service.get(owner, workspace.id, firstUpload.artworkId);
    const draft = detail.versions.find((version) => version.id === firstVersion.id)!;
    assert.equal(draft.rights?.revision, 1); assert.equal(draft.rights?.status, "draft");
    await assert.rejects(service.saveRights(operator, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 1, rights, review: true }), statusError(403));
    await assert.rejects(service.saveRights(owner, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 1, rights: { holder: rights.holder }, review: true }), statusError(400));
    await service.saveRights(owner, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 1, rights, review: true });
    detail = await service.get(owner, workspace.id, firstUpload.artworkId);
    assert.equal(detail.versions.find((version) => version.id === firstVersion.id)?.rights?.status, "reviewed");
    await assert.rejects(service.saveRights(owner, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 2, rights: { ...rights, briefId: otherBrief.id } }), statusError(400));
    await assert.rejects(service.saveRights(owner, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 2, rights: { ...rights, referenceUrl: "javascript:alert(1)" } }), statusError(400));
  });

  await t.test("private authenticated file responses return original bytes and every old version remains addressable after replacement", async () => {
    const response = await fileRoute.GET(request(owner, collectionPath + `/${firstUpload.artworkId}/versions/${firstVersion.id}/file?download=1`), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId, versionId: firstVersion.id }) });
    assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /private.*no-store/u); assert.equal(response.headers.get("content-type"), "image/png"); assert.match(response.headers.get("content-disposition") ?? "", /attachment/u); assert.equal(sha(Buffer.from(await response.arrayBuffer())), sha(original));
    clock = new Date("2026-12-01T13:02:00Z");
    const replacement = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "T-Rex-revised.png", contentType: "image/png", byteSize: revised.length });
    store.upload(replacement.upload.url, revised);
    secondVersion = await service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: replacement.uploadId });
    assert.notEqual(secondVersion.id, firstVersion.id); assert.equal(secondVersion.number, 2); assert.equal(secondVersion.sha256, sha(revised));
    const first = await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id); const second = await service.download(owner, workspace.id, firstUpload.artworkId, secondVersion.id);
    assert.deepEqual(first.bytes, original); assert.deepEqual(second.bytes, revised);
    const detail = await service.get(owner, workspace.id, firstUpload.artworkId); assert.equal(detail.versions.length, 2);
    assert.equal(detail.versions.find((version) => version.id === firstVersion.id)?.rights?.status, "reviewed"); assert.equal(secondVersion.rights, null);
    store.objects.set(firstStagingKey, revised);
    assert.equal(sha((await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id)).bytes), sha(original), "A replayed staging PUT cannot replace the immutable final master.");
  });

  await t.test("invalid or failed replacements remain incomplete and leave both completed versions and their rights intact", async () => {
    const invalid = Buffer.from("Pretend this is a PNG even though the browser sent image/png");
    const upload = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "forged.png", contentType: "image/png", byteSize: invalid.length });
    store.upload(upload.upload.url, invalid);
    await assert.rejects(service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: upload.uploadId }), statusError(400));
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, 2);
    assert.equal(sha((await service.download(owner, workspace.id, firstUpload.artworkId, secondVersion.id)).bytes), sha(revised));
    const retry = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "retry.png", contentType: "image/png", byteSize: revised.length });
    store.upload(retry.upload.url, revised); store.failNextWrite();
    await assert.rejects(service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: retry.uploadId }), statusError(503));
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, 2);
    const recovered = await service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: retry.uploadId });
    assert.equal(recovered.id, retry.versionId); assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, 3);
  });

  await t.test("later rights corrections append a new revision while the exact reviewed wording and original version stay retrievable", async () => {
    await service.saveRights(operator, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 2, rights: { ...rights, permittedUses: "Updated physical print licence awaiting review" } });
    const detail = await service.get(owner, workspace.id, firstUpload.artworkId);
    const version = detail.versions.find((item) => item.id === firstVersion.id)!;
    assert.equal(version.rights?.revision, 3); assert.equal(version.rights?.status, "draft"); assert.equal(version.rights?.permittedUses, "Updated physical print licence awaiting review");
    const reviewed = version.rightsHistory.find((entry) => entry.revision === 2)!;
    assert.equal(reviewed.status, "reviewed"); assert.equal(reviewed.permittedUses, rights.permittedUses); assert.equal(reviewed.holder, rights.holder); assert.equal(reviewed.briefId, brief.id); assert.equal(reviewed.actorId, owner.id);
    assert.equal(sha((await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id)).bytes), sha(original));
    await assert.rejects(service.saveRights(owner, workspace.id, firstUpload.artworkId, firstVersion.id, { revision: 2, rights }), statusError(409));
  });

  await t.test("database guards retain immutable version metadata, upload provenance and reviewed rights evidence", async () => {
    const immutableError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001");
    await assert.rejects(database.pool.query("UPDATE artwork_versions SET sha256=$1 WHERE id=$2", ["f".repeat(64), firstVersion.id]), immutableError);
    await assert.rejects(database.pool.query("UPDATE artwork_uploads SET filename='replacement-forged.png' WHERE id=$1", [firstUpload.uploadId]), immutableError);
    await assert.rejects(database.pool.query("UPDATE artwork_rights_revisions SET content='{}'::jsonb WHERE version_id=$1 AND revision=2", [firstVersion.id]), immutableError);
    await assert.rejects(database.pool.query("DELETE FROM artwork_rights_revisions WHERE version_id=$1 AND revision=2", [firstVersion.id]), immutableError);
    const reviewed = (await service.get(owner, workspace.id, firstUpload.artworkId)).versions.find((version) => version.id === firstVersion.id)!.rightsHistory.find((entry) => entry.revision === 2)!;
    assert.equal(reviewed.permittedUses, rights.permittedUses);
    assert.equal(sha((await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id)).bytes), sha(original));
  });

  await t.test("request metadata cannot forge dimensions, object keys, ownership, byte size, version context or rights history", async () => {
    await assert.rejects(service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "Forged", filename: "image.png", contentType: "image/png", byteSize: revised.length, key: "another/workspace/master" }), statusError(400));
    await assert.rejects(service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "Too big", filename: "image.png", contentType: "image/png", byteSize: 100 * 1024 * 1024 + 1 }), statusError(400));
    await assert.rejects(service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "Unsupported", filename: "image.svg", contentType: "image/svg+xml", byteSize: 100 }), statusError(400));
    const mismatch = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "Wrong size", filename: "image.png", contentType: "image/png", byteSize: revised.length + 1 });
    store.upload(mismatch.upload.url, revised);
    await assert.rejects(service.completeUpload(owner, workspace.id, mismatch.artworkId, { uploadId: mismatch.uploadId }), statusError(400));
    await assert.rejects(service.completeUpload(owner, workspace.id, mismatch.artworkId, { uploadId: firstUpload.uploadId }), statusError(404));
    const foreign = await service.beginUpload(other, otherWorkspace.id, { requestKey: randomUUID(), title: "Other private art", filename: "other.png", contentType: "image/png", byteSize: revised.length });
    await assert.rejects(service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: foreign.artworkId, filename: "wrong.png", contentType: "image/png", byteSize: revised.length }), statusError(404));
    await assert.rejects(service.download(owner, workspace.id, firstUpload.artworkId, randomUUID()), statusError(404));
  });

  await t.test("title filtering and detail APIs return only the authorised workspace and never object-store capabilities", async () => {
    const listing = await service.list(owner, workspace.id, { q: "T-Rex" }); assert.equal(listing.total, 1); assert.equal(listing.items[0].id, firstUpload.artworkId);
    assert.equal((await service.list(owner, workspace.id, { q: "does not exist" })).total, 0);
    const detail = await artworkRoute.GET(request(operator, collectionPath + `/${firstUpload.artworkId}`), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId }) });
    assert.equal(detail.status, 200); assert.doesNotMatch(JSON.stringify(await detail.json()), /X-Amz-Signature|private-r2\.example|staging\/|masters\//u);
    for (const person of [reviewer, other, admin]) {
      assert.equal((await fileRoute.GET(request(person, collectionPath + `/${firstUpload.artworkId}/versions/${firstVersion.id}/file`), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId, versionId: firstVersion.id }) })).status, 403);
      assert.equal((await artworkRoute.GET(request(person, collectionPath + `/${firstUpload.artworkId}`), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId }) })).status, 403);
    }
  });

  await t.test("expired interrupted uploads require a new capability and cannot create a completed version", async () => {
    const upload = await service.beginUpload(operator, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "expired.png", contentType: "image/png", byteSize: revised.length });
    store.upload(upload.upload.url, revised); clock = new Date(clock.getTime() + 86_400_001);
    await assert.rejects(service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: upload.uploadId }), statusError(409));
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, 3);
  });

  await t.test("revocation blocks a pending completion and every fresh preview, download, rights edit and upload while preserving personal work", async () => {
    const upload = await service.beginUpload(operator, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "revoked.png", contentType: "image/png", byteSize: revised.length });
    store.upload(upload.upload.url, revised);
    const gate = store.blockRead();
    const completing = service.completeUpload(operator, workspace.id, firstUpload.artworkId, { uploadId: upload.uploadId });
    const completionDenied = assert.rejects(completing, statusError(403));
    await gate.started; await invitations.revoke(owner, workspace.id, operator.id); gate.release(); await completionDenied;
    const context = { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId, versionId: firstVersion.id }) };
    assert.equal((await fileRoute.GET(request(operator, collectionPath + `/${firstUpload.artworkId}/versions/${firstVersion.id}/file`), context)).status, 403);
    assert.equal((await rightsRoute.PATCH(request(operator, collectionPath + `/${firstUpload.artworkId}/versions/${firstVersion.id}/rights`, "PATCH", { revision: 2, rights }), context)).status, 403);
    assert.equal((await completeRoute.POST(request(operator, collectionPath + `/${firstUpload.artworkId}/uploads/${upload.uploadId}/complete`, "POST", {}), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId, uploadId: upload.uploadId }) })).status, 403);
    await assert.rejects(service.beginUpload(operator, workspace.id, { requestKey: randomUUID(), title: "No access", filename: "no.png", contentType: "image/png", byteSize: revised.length }), statusError(403));
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, 3);
    assert.equal(sha((await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id)).bytes), sha(original));
    const personal = await service.beginUpload(operator, personalWorkspace.id, { requestKey: randomUUID(), title: "Personal work remains", filename: "personal.png", contentType: "image/png", byteSize: revised.length });
    store.upload(personal.upload.url, revised); const ownVersion = await service.completeUpload(operator, personalWorkspace.id, personal.artworkId, { uploadId: personal.uploadId });
    assert.equal(sha((await service.download(operator, personalWorkspace.id, personal.artworkId, ownVersion.id)).bytes), sha(revised));
    const personalDraft = await createResourceRepository(database.prisma).create(operator, "listings", { title: "Personal draft still works" });
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: personalDraft.id } })).workspaceId, personalWorkspace.id);
  });

  await t.test("a lost immutable-write response recovers only matching retained bytes and cannot bind overwritten staging bytes", async () => {
    const first = await sharp({ create: { width: 40, height: 60, channels: 4, background: { r: 190, g: 110, b: 70, alpha: 0.5 } } }).png({ compressionLevel: 0, adaptiveFiltering: false }).toBuffer();
    const changed = await sharp({ create: { width: 40, height: 60, channels: 4, background: { r: 80, g: 150, b: 110, alpha: 0.5 } } }).png({ compressionLevel: 0, adaptiveFiltering: false }).toBuffer();
    assert.equal(first.length, changed.length, "The competing file must pass the same declared byte-size check."); assert.notEqual(sha(first), sha(changed));
    const before = (await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length;
    const matching = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "response-lost.png", contentType: "image/png", byteSize: first.length });
    store.upload(matching.upload.url, first); store.loseNextWriteResponse();
    await assert.rejects(service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: matching.uploadId }), statusError(503));
    const matchingFinalKey = store.calls.filter((call) => call.operation === "write").at(-1)!.key;
    assert.deepEqual(store.objects.get(matchingFinalKey), first, "The provider already retained the exact validated original despite the lost response.");
    assert.equal(await database.prisma.artworkVersion.findUnique({ where: { id: matching.versionId } }), null);
    const recovered = await service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: matching.uploadId });
    assert.equal(recovered.id, matching.versionId); assert.equal(recovered.sha256, sha(first));
    const repeated = await service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: matching.uploadId }); assert.equal(repeated.id, recovered.id);
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, before + 1);
    assert.deepEqual((await service.download(owner, workspace.id, firstUpload.artworkId, recovered.id)).bytes, first);

    const competing = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), artworkId: firstUpload.artworkId, filename: "staging-changed.png", contentType: "image/png", byteSize: first.length });
    store.upload(competing.upload.url, first); store.loseNextWriteResponse();
    await assert.rejects(service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: competing.uploadId }), statusError(503));
    const competingFinalKey = store.calls.filter((call) => call.operation === "write").at(-1)!.key;
    store.upload(competing.upload.url, changed);
    await assert.rejects(service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: competing.uploadId }), statusError(409));
    assert.deepEqual(store.objects.get(competingFinalKey), first, "Retry cannot overwrite the already retained original.");
    assert.equal(await database.prisma.artworkVersion.findUnique({ where: { id: competing.versionId } }), null, "No version may attach the changed metadata to the earlier retained bytes.");
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, before + 1);
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).uploads.find((upload) => upload.id === competing.uploadId)?.failureReason, "version_conflict");
    store.upload(competing.upload.url, first);
    const restored = await service.completeUpload(owner, workspace.id, firstUpload.artworkId, { uploadId: competing.uploadId });
    assert.equal(restored.id, competing.versionId); assert.equal(restored.sha256, sha(first));
    assert.deepEqual((await service.download(owner, workspace.id, firstUpload.artworkId, restored.id)).bytes, first);
    assert.equal((await service.get(owner, workspace.id, firstUpload.artworkId)).versions.length, before + 2);
  });

  await t.test("revocation during a private file read denies the response after storage returns its bytes", async () => {
    await grant(operator, "operator");
    const gate = store.blockRead();
    const response = fileRoute.GET(request(operator, collectionPath + `/${firstUpload.artworkId}/versions/${firstVersion.id}/file`), { params: Promise.resolve({ workspaceId: workspace.id, artworkId: firstUpload.artworkId, versionId: firstVersion.id }) });
    await gate.started; await invitations.revoke(owner, workspace.id, operator.id); gate.release();
    const denied = await response;
    assert.equal(denied.status, 403); assert.match(denied.headers.get("content-type") ?? "", /application\/json/u); assert.doesNotMatch(await denied.text(), /X-Amz|private-r2|artwork-versions/u);
    assert.deepEqual((await service.download(owner, workspace.id, firstUpload.artworkId, firstVersion.id)).bytes, original);
  });
});
