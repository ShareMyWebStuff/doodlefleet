import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import sharp from "sharp";
import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createArtworkService } from "../lib/artwork/service";
import { createPrintService } from "../lib/prints/service";
import { normalizePrintSettings } from "../lib/prints/geometry";
import { createRenderWorker } from "../lib/render-jobs/worker";
import { createMockupService } from "../lib/mockups/service";
import { renderMockupPreview } from "../lib/mockups/renderer";
import { createInvitationService } from "../lib/workspaces/invitations";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { renderFixtureStorage } from "./helpers/render-storage";
import { setFixtureMockupService } from "./helpers/mockup-runtime";
import { hallwayOpenings, hallwayOverlay, hallwayPhoto, mockupSha, mockupTrexMaster } from "./helpers/mockup-fixtures";

register(new URL("./helpers/mockup-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string };
const denied = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);

test("PP-016 additive migration preserves genuine PP-015 original masters, print files and retained approvals", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202100000_print_preflight_approvals" }); t.after(() => database.close());
  const owner = await database.prisma.user.create({ data: { id: "legacy-mockup-owner", name: "Existing merchant", email: "legacy-mockup@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const store = renderFixtureStorage();
  const bytes = await sharp({ create: { width: 300, height: 375, channels: 4, background: { r: 100, g: 180, b: 110, alpha: 1 } } }).png().toBuffer();
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage }); const upload = await artwork.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "Existing T-Rex master", filename: "T-Rex-original.png", contentType: "image/png", byteSize: bytes.length }); store.upload(upload.upload.url, bytes);
  const master = await artwork.completeUpload(owner, workspace.id, upload.artworkId, { uploadId: upload.uploadId });
  const prints = createPrintService({ database: database.prisma, storage: store.storage }); const settings = normalizePrintSettings({ size: { family: "4:5", width: 1, height: 1.25, unit: "in", orientation: "portrait" }, mode: "fit" });
  let prepared = await prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: upload.artworkId, versionId: master.id, settings });
  await prints.queue(owner, workspace.id, prepared.preparation.id, { revision: 1, purpose: "preview", requestKey: randomUUID() }); await prints.queue(owner, workspace.id, prepared.preparation.id, { revision: 1, purpose: "full", requestKey: randomUUID() });
  await createRenderWorker({ database: database.prisma, storage: store.storage }).runOnce({ concurrency: 2 }); prepared = await prints.get(owner, workspace.id, prepared.preparation.id);
  assert.equal(prepared.current.preview?.status, "completed"); assert.equal(prepared.current.full?.status, "completed");
  await prints.review(owner, workspace.id, prepared.preparation.id, { revision: 1, previewChecksum: prepared.current.preview!.result!.sha256, clippingConfirmed: true });
  await prints.approve(owner, workspace.id, prepared.preparation.id, { revision: 1, outputChecksum: prepared.current.full!.result!.sha256, inspectedOutput: true });
  const tables = ["user", "workspaces", "artworks", "artwork_uploads", "artwork_versions", "render_jobs", "artwork_renders", "render_job_items", "print_preparations", "print_revisions", "print_render_links", "print_visual_reviews", "print_approvals"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records(); await database.migrate(); assert.deepEqual(await records(), before); await database.migrate(); assert.deepEqual(await records(), before);
  assert.equal(mockupSha((await prints.download(owner, workspace.id, prepared.preparation.id, { revision: 1, purpose: "full" })).bytes), prepared.current.full!.result!.sha256);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-016 private templates retain tested geometry, assets and immutable scene versions under fresh workspace authority", async (t) => {
  const database = await createTestDatabase(); const environmentKeys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"]; const previous = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"); Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const emails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = []; const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (email) => { emails.push(email); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); } }); let account = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++account); const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "MockupFixture1234!", callbackURL: "/dashboard" }) })); assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = emails.findLast((entry) => entry.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ") };
  }
  const owner = await identity("mockup-owner"); const operator = await identity("mockup-operator"); const reviewer = await identity("mockup-reviewer"); const stranger = await identity("mockup-stranger"); const admin = await identity("mockup-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger); const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"]] as const) { await invitations.invite(owner, workspace.id, person.email, role); const link = invitationEmails.findLast((entry) => entry.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!); }
  const store = renderFixtureStorage(); let now = new Date("2026-12-02T13:00:00Z"); const service = createMockupService({ database: database.prisma, storage: store.storage, now: () => now }); setFixtureMockupService(service);
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now: () => now }); const artBytes = await mockupTrexMaster();
  const artUpload = await artwork.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "T-Rex test placement", filename: "trex.png", contentType: "image/png", byteSize: artBytes.length }); store.upload(artUpload.upload.url, artBytes); const artVersion = await artwork.completeUpload(owner, workspace.id, artUpload.artworkId, { uploadId: artUpload.uploadId });
  const foreignUpload = await artwork.beginUpload(stranger, otherWorkspace.id, { requestKey: randomUUID(), title: "Private other artwork", filename: "other.png", contentType: "image/png", byteSize: artBytes.length }); store.upload(foreignUpload.upload.url, artBytes); const foreignVersion = await artwork.completeUpload(stranger, otherWorkspace.id, foreignUpload.artworkId, { uploadId: foreignUpload.uploadId });
  const collection = await import("../app/api/workspaces/[workspaceId]/mockup-templates/route"); const detailRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/route"); const uploadRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/uploads/route"); const completeRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/uploads/[assetId]/complete/route");
  const testRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/test/route"); const versionRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/versions/route"); const archiveRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/archive/route"); const assetRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/assets/[assetId]/file/route"); const previewRoute = await import("../app/api/workspaces/[workspaceId]/mockup-templates/[templateId]/preview/route");
  const path = `/api/workspaces/${workspace.id}/mockup-templates`; const request = (person: Identity | null, suffix = "", method = "GET", body?: unknown, origin = baseURL) => new Request(baseURL + path + suffix, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let detail!: Awaited<ReturnType<typeof service.get>>; let baseAssetId!: string; let overlayAssetId!: string; let firstPreview!: Buffer; let firstVersionNumber!: number;
  const context = () => ({ params: Promise.resolve({ workspaceId: workspace.id, templateId: detail.template.id }) });
  async function sourceUpload(kind: "base" | "overlay", bytes: Buffer, options: { baseAssetId?: string; person?: Identity; wid?: string; templateId?: string; filename?: string; contentType?: string } = {}) {
    const person = options.person ?? owner; const wid = options.wid ?? workspace.id; const templateId = options.templateId ?? detail.template.id;
    const prepared = await service.beginUpload(person, wid, templateId, { requestKey: randomUUID(), kind, filename: options.filename ?? (kind + ".png"), contentType: options.contentType ?? "image/png", byteSize: bytes.length, ...(options.baseAssetId ? { baseAssetId: options.baseAssetId } : {}) });
    store.upload(prepared.upload.url, bytes); return service.completeUpload(person, wid, templateId, { assetId: prepared.assetId });
  }
  async function saveDraft(openings = hallwayOpenings(artVersion.id), overlay: string | null = overlayAssetId) { detail = await service.saveDraft(owner, workspace.id, detail.template.id, { revision: detail.template.revision, name: "Three-frame hallway", baseAssetId, overlayAssetId: overlay, openings }); return detail; }

  await t.test("only verified owners and active Operators can create or inspect private templates through actual routes", async () => {
    for (const person of [null, reviewer, stranger, admin]) assert.equal((await collection.GET(request(person), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, person ? 403 : 401);
    const input = { requestKey: randomUUID(), name: "Three-frame hallway" }; const created = await collection.POST(request(operator, "", "POST", input), { params: Promise.resolve({ workspaceId: workspace.id }) }); assert.equal(created.status, 201); detail = await created.json();
    const repeated = await service.create(operator, workspace.id, input); assert.equal(repeated.template.id, detail.template.id);
    assert.equal((await collection.POST(request(owner, "", "POST", { requestKey: randomUUID(), name: "Cross origin" }, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
    assert.equal(detail.versions.length, 0);
  });

  await t.test("room and transparent overlay uploads remain private and preserve exact original bytes and oriented metadata", async () => {
    const base = await sourceUpload("base", await hallwayPhoto()); baseAssetId = base.id; assert.equal(base.status, "completed"); assert.equal(base.width, 1000); assert.equal(base.height, 600);
    detail = await service.saveDraft(owner, workspace.id, detail.template.id, { revision: detail.template.revision, name: "Three-frame hallway", baseAssetId, overlayAssetId: null, openings: [] });
    assert.equal(detail.draft.baseAssetId, baseAssetId); assert.equal(detail.draft.openings.length, 0);
    await assert.rejects(service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() }), denied(400));
    const overlay = await sourceUpload("overlay", await hallwayOverlay(), { baseAssetId }); overlayAssetId = overlay.id; assert.equal(overlay.status, "completed"); assert.equal(overlay.hasAlpha, true);
    const response = await assetRoute.GET(request(owner, `/${detail.template.id}/assets/${baseAssetId}/file`), { params: Promise.resolve({ workspaceId: workspace.id, templateId: detail.template.id, assetId: baseAssetId }) }); assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /private.*no-store/u); assert.equal(mockupSha(Buffer.from(await response.arrayBuffer())), mockupSha(await hallwayPhoto()));
    const mismatched = await sharp({ create: { width: 600, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    await assert.rejects(sourceUpload("overlay", mismatched, { baseAssetId }), (error: unknown) => denied(400)(error) && /size|dimension|align|1000|600/iu.test(String(error)));
    await assert.rejects(sourceUpload("base", Buffer.from("A file claiming PNG that is not an image")), denied(400));
    detail = await service.get(owner, workspace.id, detail.template.id); assert.ok(detail.assets.some((asset) => asset.status === "failed"));
    assert.doesNotMatch(JSON.stringify(detail), /X-Amz-Signature|private-render-fixture|mockup-sources\//u);
  });

  await t.test("the original-uploader completion capability cannot be forged, moved or converted into another workspace asset", async () => {
    const bytes = await hallwayPhoto(); const pending = await service.beginUpload(operator, workspace.id, detail.template.id, { requestKey: randomUUID(), kind: "base", filename: "pending-room.png", contentType: "image/png", byteSize: bytes.length });
    assert.equal((await completeRoute.POST(request(owner, `/${detail.template.id}/uploads/${pending.assetId}/complete`, "POST", {}), { params: Promise.resolve({ workspaceId: workspace.id, templateId: detail.template.id, assetId: pending.assetId }) })).status, 403);
    await assert.rejects(service.completeUpload(operator, workspace.id, detail.template.id, { assetId: pending.assetId }), denied(409));
    store.upload(pending.upload.url, bytes); await service.completeUpload(operator, workspace.id, detail.template.id, { assetId: pending.assetId });
    const duplicate = await service.completeUpload(operator, workspace.id, detail.template.id, { assetId: pending.assetId }); assert.equal(duplicate.id, pending.assetId);
    assert.equal((await uploadRoute.POST(request(owner, `/${detail.template.id}/uploads`, "POST", { requestKey: randomUUID(), kind: "base", filename: "forged.png", contentType: "image/png", byteSize: bytes.length, objectKey: "another/workspace" }), context())).status, 400);
  });

  await t.test("ordered hallway openings keep overridden ratios, source-pixel corners, exact artwork references and crop positions after refresh", async () => {
    await saveDraft(); const reopened = await createMockupService({ database: database.prisma, storage: store.storage }).get(owner, workspace.id, detail.template.id);
    assert.deepEqual(reopened.draft.openings, detail.draft.openings); assert.equal(reopened.draft.openings[0].ratio.overridden, true); assert.equal(reopened.draft.openings[1].ratio.orientation, "landscape"); assert.deepEqual(reopened.draft.openings[0].corners, hallwayOpenings(artVersion.id)[0].corners);
    assert.equal(reopened.draft.baseAssetId, baseAssetId); assert.equal(reopened.draft.overlayAssetId, overlayAssetId);
  });

  await t.test("crossed and ambiguously overlapping openings identify the affected frame and cannot change the saved draft", async () => {
    const before = await service.get(owner, workspace.id, detail.template.id); const crossed = hallwayOpenings(artVersion.id); crossed[0].corners = [crossed[0].corners[0], crossed[0].corners[2], crossed[0].corners[1], crossed[0].corners[3]];
    await assert.rejects(saveDraft(crossed), (error: unknown) => denied(400)(error) && /T-Rex portrait/u.test(String(error)));
    const overlapping = hallwayOpenings(artVersion.id); overlapping[1].corners = overlapping[0].corners.map((point) => ({ x: point.x + 10, y: point.y + 10 })) as typeof overlapping[1]["corners"];
    await assert.rejects(saveDraft(overlapping), denied(400)); assert.deepEqual((await service.get(owner, workspace.id, detail.template.id)).draft, before.draft);
    const foreign = hallwayOpenings(foreignVersion.id); await assert.rejects(saveDraft(foreign), denied(400));
  });

  await t.test("Test placement composites the scoped real T-Rex and samples beneath the shadow and persists one repeatable test", async () => {
    const requestKey = randomUUID(); const tested = await testRoute.POST(request(owner, `/${detail.template.id}/test`, "POST", { revision: detail.template.revision, requestKey }), context()); assert.equal(tested.status, 200); detail = await tested.json();
    assert.equal(detail.currentTest?.status, "completed"); assert.ok(detail.currentTest?.preview); const id = detail.currentTest!.id;
    const repeated = await service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey }); assert.equal(repeated.currentTest?.id, id);
    const file = await previewRoute.GET(request(owner, `/${detail.template.id}/preview?testId=${id}`), context()); assert.equal(file.status, 200); firstPreview = Buffer.from(await file.arrayBuffer()); assert.equal(mockupSha(firstPreview), detail.currentTest!.preview!.sha256);
  });

  await t.test("version saving requires the matching completed test and concurrent clicks create one immutable version", async () => {
    const testId = detail.currentTest!.id; const input = { revision: detail.template.revision, testId };
    const results = await Promise.all([service.saveVersion(owner, workspace.id, detail.template.id, input), service.saveVersion(owner, workspace.id, detail.template.id, input)]);
    assert.equal(results[0].versions.length, 1); assert.equal(results[1].versions.length, 1); detail = await service.get(owner, workspace.id, detail.template.id); firstVersionNumber = detail.versions[0].number;
    assert.equal(firstVersionNumber, 1); assert.equal(detail.versions[0].preview.sha256, mockupSha(firstPreview));
    const file = await service.downloadPreview(owner, workspace.id, detail.template.id, { version: 1 }); assert.deepEqual(file.bytes, firstPreview);
    const immutable = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001");
    await assert.rejects(database.pool.query("UPDATE mockup_template_versions SET openings='[]'::jsonb WHERE template_id=$1 AND number=1", [detail.template.id]), immutable);
    await assert.rejects(database.pool.query("DELETE FROM mockup_template_versions WHERE template_id=$1 AND number=1", [detail.template.id]), immutable);
    await assert.rejects(database.pool.query("UPDATE mockup_assets SET sha256=$1 WHERE id=$2", ["f".repeat(64), baseAssetId]), immutable);
    await assert.rejects(database.pool.query("INSERT INTO mockup_assets (id,template_id,workspace_id,request_key,kind,staging_key,object_key,filename,content_type,byte_size,uploader_id,uploader_name,expires_at,status,width,height,sha256,has_alpha,orientation,completed_at) SELECT $1,template_id,workspace_id,$2,kind,'artwork-staging/'||workspace_id||'/'||template_id::text||'/invalid','mockup-sources/'||workspace_id||'/'||template_id::text||'/'||($1::uuid)::text||'/original',filename,content_type,byte_size,uploader_id,uploader_name,expires_at,'completed',NULL,height,sha256,has_alpha,orientation,completed_at FROM mockup_assets WHERE id=$3", [randomUUID(), randomUUID(), baseAssetId]), (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23514"));
  });

  await t.test("changing a ratio/crop invalidates the former test while version two preserves version one's original preview", async () => {
    const previousTest = detail.currentTest!.id; const changed = hallwayOpenings(artVersion.id); changed[0].ratio = { family: "5:7", orientation: "portrait", overridden: true }; changed[0].crop = { x: 1, y: 0.5 };
    await saveDraft(changed); await assert.rejects(service.saveVersion(owner, workspace.id, detail.template.id, { revision: detail.template.revision, testId: previousTest }), denied(409));
    await assert.rejects(service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision - 1, requestKey: randomUUID() }), denied(409));
    detail = await service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() }); detail = await service.saveVersion(owner, workspace.id, detail.template.id, { revision: detail.template.revision, testId: detail.currentTest!.id });
    assert.equal(detail.versions.length, 2); assert.equal(detail.versions[0].number, 2); assert.equal(detail.versions[0].openings[0].ratio.family, "5:7"); assert.equal(detail.versions[0].openings[0].crop.x, 1);
    assert.deepEqual((await service.downloadPreview(owner, workspace.id, detail.template.id, { version: firstVersionNumber })).bytes, firstPreview); assert.notEqual(detail.versions[0].preview.sha256, mockupSha(firstPreview));
  });

  await t.test("a template without an overlay tests and saves normally without changing previously saved sources", async () => {
    await saveDraft(detail.draft.openings, null); detail = await service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() }); detail = await service.saveVersion(owner, workspace.id, detail.template.id, { revision: detail.template.revision, testId: detail.currentTest!.id });
    assert.equal(detail.versions[0].overlayAssetId, null); assert.deepEqual((await service.downloadPreview(owner, workspace.id, detail.template.id, { version: firstVersionNumber })).bytes, firstPreview);
    // Historical overlay metadata must remain available after it leaves both
    // the current draft and the bounded list of recent interrupted uploads.
    for (let index = 0; index < 101; index++) { now = new Date(now.getTime() + 1); await service.beginUpload(owner, workspace.id, detail.template.id, { requestKey: randomUUID(), kind: "base", filename: `Later interrupted room ${index}.png`, contentType: "image/png", byteSize: 10 }); }
    const reopened = await service.get(owner, workspace.id, detail.template.id);
    assert.ok(reopened.assets.some((asset) => asset.id === overlayAssetId && asset.status === "completed"));
    assert.ok(reopened.assets.some((asset) => asset.id === baseAssetId && asset.status === "completed"));
    assert.deepEqual((await service.downloadPreview(owner, workspace.id, detail.template.id, { version: firstVersionNumber })).bytes, firstPreview);
  });

  await t.test("private collection, detail, asset, test, version and preview routes never expose another merchant's scene", async () => {
    for (const person of [stranger, reviewer, admin]) {
      assert.equal((await detailRoute.GET(request(person, `/${detail.template.id}`), context())).status, 403);
      assert.equal((await assetRoute.GET(request(person, `/${detail.template.id}/assets/${baseAssetId}/file`), { params: Promise.resolve({ workspaceId: workspace.id, templateId: detail.template.id, assetId: baseAssetId }) })).status, 403);
      assert.equal((await previewRoute.GET(request(person, `/${detail.template.id}/preview?version=1`), context())).status, 403);
      assert.equal((await testRoute.POST(request(person, `/${detail.template.id}/test`, "POST", { revision: detail.template.revision, requestKey: randomUUID() }), context())).status, 403);
      assert.equal((await versionRoute.POST(request(person, `/${detail.template.id}/versions`, "POST", { revision: detail.template.revision, testId: detail.currentTest!.id }), context())).status, 403);
    }
    assert.doesNotMatch(JSON.stringify(await service.get(owner, workspace.id, detail.template.id)), /objectKey|stagingKey|leaseId|X-Amz-Signature|private-render-fixture/u);
  });

  await t.test("revocation prevents an already-open edit, test and fresh download without removing personal workspace access", async () => {
    detail = await service.saveDraft(owner, workspace.id, detail.template.id, { revision: detail.template.revision, name: "Hallway awaiting a final access check", baseAssetId, overlayAssetId: null, openings: detail.draft.openings });
    let entered!: () => void; let release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }); const waiting = new Promise<void>((resolve) => { release = resolve; });
    const delayed = createMockupService({ database: database.prisma, storage: store.storage, now: () => now, render: async (input) => { entered(); await waiting; return renderMockupPreview(input); } });
    const writesBefore = store.calls.filter((call) => call.operation === "write" && call.key.startsWith("mockup-previews/")).length;
    const rendering = delayed.testPlacement(operator, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() }); const rejected = assert.rejects(rendering, denied(403));
    await started; await invitations.revoke(owner, workspace.id, operator.id); release(); await rejected;
    assert.equal(store.calls.filter((call) => call.operation === "write" && call.key.startsWith("mockup-previews/")).length, writesBefore, "Revocation during a placement test prevents its private result from being written or exposed.");
    assert.equal((await detailRoute.PATCH(request(operator, `/${detail.template.id}`, "PATCH", { revision: detail.template.revision, name: "Forbidden stale form", baseAssetId, overlayAssetId: null, openings: detail.draft.openings }), context())).status, 403);
    assert.equal((await testRoute.POST(request(operator, `/${detail.template.id}/test`, "POST", { revision: detail.template.revision, requestKey: randomUUID() }), context())).status, 403);
    assert.equal((await previewRoute.GET(request(operator, `/${detail.template.id}/preview?version=1`), context())).status, 403);
    const personal = await service.create(operator, personalWorkspace.id, { requestKey: randomUUID(), name: "Personal template remains available" }); assert.equal(personal.access.id, personalWorkspace.id);
    assert.deepEqual((await service.downloadPreview(owner, workspace.id, detail.template.id, { version: 1 })).bytes, firstPreview);
  });

  await t.test("archiving removes a template from active selections but retains every version and its private preview", async () => {
    now = new Date(now.getTime() + 1); const newer = await service.create(owner, workspace.id, { requestKey: randomUUID(), name: "Newest second room" }); assert.equal((await service.list(owner, workspace.id)).records[0].id, newer.template.id);
    const response = await archiveRoute.POST(request(owner, `/${detail.template.id}/archive`, "POST", { revision: detail.template.revision }), context()); assert.equal(response.status, 200); detail = await response.json(); assert.ok(detail.template.archivedAt);
    assert.equal((await service.list(owner, workspace.id)).records.some((record) => record.id === detail.template.id), false);
    assert.equal((await service.list(owner, workspace.id, { archived: true })).records.some((record) => record.id === detail.template.id), true);
    await assert.rejects(service.testPlacement(owner, workspace.id, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() }), denied(409));
    assert.deepEqual((await service.downloadPreview(owner, workspace.id, detail.template.id, { version: 1 })).bytes, firstPreview);
  });
});
