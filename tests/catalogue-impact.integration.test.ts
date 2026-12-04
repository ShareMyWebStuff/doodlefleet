import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { CatalogueImpactDetail } from "../lib/catalogue-impact/policy";
import { createRenderWorker } from "../lib/render-jobs/worker";
import { createCollectionService } from "../lib/collections/service";
import { createDigitalFilePackService } from "../lib/digital-file-packs/service";
import { catalogueImpactJourneyFixture, executeCatalogueImpactJourney } from "./helpers/catalogue-impact-journey";
import { catalogueImpactRoute } from "./helpers/catalogue-impact-http";
import { impactFileHash } from "./helpers/catalogue-impact-fixtures";

register(new URL("./helpers/catalogue-impact-runtime-loader.mjs", import.meta.url));
const status = (code: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === code);

test("PP050 reviewed catalogue changes preserve exact historical files and isolate regeneration from fulfilment", { timeout: 300_000 }, async (t) => {
  const fixture = await catalogueImpactJourneyFixture(); t.after(fixture.close);
  let journey!: Awaited<ReturnType<typeof executeCatalogueImpactJourney>>;
  let supplier!: Awaited<ReturnType<typeof fixture.framedSupplier>>;
  let retained!: Awaited<ReturnType<typeof fixture.approvedOrder>>;
  let handover!: Awaited<ReturnType<typeof fixture.handover>>;
  let originalProduction: Buffer | null = null;

  await t.test("two drafts and one live listing share one exact template output; duplicate confirmation queues it once for review", async () => { journey = await executeCatalogueImpactJourney(fixture); });
  await t.test("a new affected listing invalidates the reviewed preview and cancellation queues nothing", async () => {
    const scenario = await fixture.newScenario("Kingfisher dependency-race room"), preview = await fixture.preview({ sourceKind: "template_version", sourceId: scenario.original.version.id, operation: "replace", replacementId: scenario.replacement.version.id });
    assert.ok(!preview.preview.references.some((row) => row.listingId === fixture.unrelated.draft.listing.id));
    const added = await fixture.listing("Kingfisher newly affected draft", scenario.scene.images[0].current.id), before = await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } });
    const response = await fixture.http.response(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: preview.preview.fingerprint, requestKey: randomUUID(), confirmed: true }, fixture.owner, { previewId: preview.preview.id });
    assert.equal(response.status, 409); const revised = await response.json() as { currentImpact?: CatalogueImpactDetail }; assert.ok(revised.currentImpact);
    assert.notEqual(revised.currentImpact.preview.fingerprint, preview.preview.fingerprint); assert.ok(revised.currentImpact.preview.references.some((row) => row.listingId === added.draft.listing.id));
    assert.equal(await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), before);
    const cancelled = await fixture.cancel(revised.currentImpact); assert.equal(cancelled.preview.status, "cancelled");
    const replay = await fixture.http.response(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: cancelled.preview.fingerprint, requestKey: randomUUID(), confirmed: true }, fixture.owner, { previewId: cancelled.preview.id }); assert.equal(replay.status, 409);
    assert.equal(await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), before);
  });
  await t.test("archiving without a replacement creates selection work while retaining the original room files", async () => {
    const scenario = await fixture.newScenario("Kingfisher room awaiting replacement"), original = await scenario.original.service.downloadPreview(fixture.owner, fixture.workspace.id, scenario.original.detail.template.id, { version: 1 });
    await assert.rejects(scenario.original.service.archive(fixture.owner, fixture.workspace.id, scenario.original.detail.template.id, { revision: scenario.original.detail.template.revision }), status(409));
    const preview = await fixture.preview({ sourceKind: "template_version", sourceId: scenario.original.version.id, operation: "archive" }); assert.ok(preview.preview.references.some((row) => row.action === "select_replacement"));
    const before = await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), confirmed = await fixture.confirm(preview);
    assert.ok(confirmed.preview.effects.some((effect) => effect.status === "needs_selection")); assert.ok(!confirmed.preview.effects.some((effect) => effect.jobId));
    assert.equal(await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), before);
    const after = await scenario.original.service.downloadPreview(fixture.owner, fixture.workspace.id, scenario.original.detail.template.id, { version: 1 }); assert.equal(impactFileHash(after.bytes), impactFileHash(original.bytes));
  });
  await t.test("withdrawing one framed supplier option creates remapping work and leaves unrelated unframed production eligible", async () => {
    supplier = await fixture.framedSupplier(); retained = supplier.order;
    await assert.rejects(retained.supplier.withdrawOption(fixture.owner, fixture.workspace.id, supplier.option.option.id, { reason: "This direct request must first review affected variants." }), status(409));
    const unaffectedBefore = await retained.supplier.productionEligibility(fixture.owner, fixture.workspace.id, retained.nursery.product.id, retained.nurseryVariant.id, { market: "GB" }); assert.equal(unaffectedBefore.productionReady, true);
    const preview = await fixture.preview({ sourceKind: "supplier_option", sourceId: supplier.option.option.id, operation: "withdraw", reason: "Fixture supplier option withdrawn after reviewing its exact catalogue impact." }); assert.ok(preview.preview.references.some((row) => row.kind === "variant" && row.action === "remap"));
    const before = await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), confirmed = await fixture.confirm(preview);
    assert.ok(!confirmed.preview.effects.some((effect) => effect.jobId)); assert.equal(await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), before);
    const remaps = confirmed.preview.effects.filter((effect) => effect.kind === "supplier_remapping"); assert.equal(remaps.length, 1); assert.ok(remaps[0].resultId);
    const task = await fixture.database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: remaps[0].resultId! } }); assert.ok(task.title.includes(supplier.variant.sku)); assert.equal(task.status, "open");
    const blocked = await retained.supplier.productionEligibility(fixture.owner, fixture.workspace.id, supplier.product.product.id, supplier.variant.id, { market: "GB" }); assert.equal(blocked.productionReady, false); assert.ok(blocked.blockers.some((row) => row.code === "withdrawn_option"));
    const unaffected = await retained.supplier.productionEligibility(fixture.owner, fixture.workspace.id, retained.nursery.product.id, retained.nurseryVariant.id, { market: "GB" }); assert.equal(unaffected.productionReady, true);
  });
  await t.test("a replacement master leaves the buyer-approved production file and authorised handover pinned to their original checksums", async () => {
    retained ??= await fixture.approvedOrder(); const before = await retained.proofService.productionFile(fixture.owner, fixture.workspace.id, retained.current.lineId, { versionId: retained.current.production.versionId }); originalProduction = before.bytes;
    assert.equal(impactFileHash(before.bytes), retained.current.production.sha256);
    handover = await fixture.handover(retained.print.source.versionId); assert.ok(handover.downloadToken);
    const replacement = await fixture.replacementMaster(retained.print.source.artworkId), head = await fixture.database.prisma.artwork.findUniqueOrThrow({ where: { id: retained.print.source.artworkId } }); assert.equal(head.currentVersionId, retained.print.source.versionId);
    const preview = await fixture.preview({ sourceKind: "artwork_version", sourceId: retained.print.source.versionId, operation: "replace", replacementId: replacement.version.id });
    assert.ok(preview.preview.references.some((row) => row.kind === "order" && row.action === "retain")); assert.ok(preview.preview.references.some((row) => row.kind === "handover" && row.action === "retain"));
    const serialized = JSON.stringify(preview); assert.ok(!serialized.includes("Fixture Buyer")); assert.ok(!serialized.includes("1 Example Street"));
    const confirmed = await fixture.confirm(preview); assert.ok(confirmed.preview.effects.some((effect) => effect.kind === "print_replacement"));
    const printEffects = confirmed.preview.effects.filter((effect) => effect.kind === "print_replacement" && effect.jobId); assert.ok(printEffects.length);
    const queued = await fixture.get(preview.preview.id); assert.ok(queued.preview.effects.filter((effect) => printEffects.some((item) => item.id === effect.id)).every((effect) => effect.status === "queued"));
    const worker = createRenderWorker({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
    for (let attempt = 0; attempt < printEffects.length * 2 + 2; attempt++) { if (!(await worker.runOnce()).claimed) break; }
    const refreshed = await fixture.get(preview.preview.id);
    for (const effect of printEffects) {
      const revision = await fixture.database.prisma.printRevision.findUniqueOrThrow({ where: { id: effect.resultId! }, include: { renders: { include: { render: true } } } });
      assert.notEqual(revision.id, revision.preparationId); assert.equal(revision.inputVersionId, replacement.version.id); assert.equal(revision.renders.length, 2); assert.ok(revision.renders.every((link) => link.render.status === "completed"));
      assert.equal(refreshed.preview.effects.find((item) => item.id === effect.id)?.status, "awaiting_review", "Impact refresh projects the exact replacement print revision's persisted render progress.");
    }
    const after = await retained.proofService.productionFile(fixture.owner, fixture.workspace.id, retained.current.lineId, { versionId: retained.current.production.versionId }); assert.equal(impactFileHash(after.bytes), retained.current.production.sha256); assert.deepEqual(after.bytes, before.bytes);
    const preserved = await fixture.handovers.download(fixture.owner, handover.downloadToken!); assert.ok(preserved.bytes.length > 0);
    const deletion = await fixture.preview({ sourceKind: "artwork_version", sourceId: retained.print.source.versionId, operation: "delete" }); assert.equal(deletion.preview.canConfirm, false); assert.ok(deletion.preview.blockers.length);
    const deletesBefore = fixture.store.calls.filter((call) => call.operation === "remove").length;
    const rejected = await fixture.http.response(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: deletion.preview.fingerprint, requestKey: randomUUID(), confirmed: true }, fixture.owner, { previewId: deletion.preview.id }); assert.equal(rejected.status, 409);
    assert.equal(fixture.store.calls.filter((call) => call.operation === "remove").length, deletesBefore);
    assert.equal(impactFileHash((await retained.proofService.productionFile(fixture.owner, fixture.workspace.id, retained.current.lineId, { versionId: retained.current.production.versionId })).bytes), retained.current.production.sha256);
  });
  await t.test("incompatible protected print bounds create explicit correction work instead of discarding the master change or old approval", async () => {
    const head = await fixture.database.prisma.artwork.findUniqueOrThrow({ where: { id: retained.print.source.artworkId } }); assert.ok(head.currentVersionId);
    const prepared = await retained.print.prints.create(fixture.owner, fixture.workspace.id, { artworkId: head.id, versionId: head.currentVersionId, requestKey: randomUUID(), title: "Kingfisher protected-text print settings", settings: { ...retained.print.detail.current.settings, mode: "fit", protectedAreas: [{ x: 3500, y: 4900, width: 50, height: 100, label: "Known text near the old master edge" }] } });
    const replacement = await fixture.replacementMaster(head.id, { width: 100, height: 150 }), preview = await fixture.preview({ sourceKind: "artwork_version", sourceId: head.currentVersionId, operation: "replace", replacementId: replacement.version.id }); assert.ok(preview.preview.work.printRevisionIds.includes(prepared.current.id));
    const confirmed = await fixture.confirm(preview), effect = confirmed.preview.effects.find((effect) => effect.sourceId === prepared.current.id && effect.kind === "print_replacement"); assert.ok(effect); assert.equal(effect.status, "needs_selection"); assert.equal(effect.jobId, null); assert.ok(effect.resultId);
    const task = await fixture.database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: effect.resultId! } }); assert.equal(task.status, "open"); assert.match(task.expectedEvidence, /protected|dimensions/iu);
    const original = await retained.proofService.productionFile(fixture.owner, fixture.workspace.id, retained.current.lineId, { versionId: retained.current.production.versionId }); assert.equal(impactFileHash(original.bytes), retained.current.production.sha256);
  });
  await t.test("retired products reject new drafts and production mappings while their order and handover remain readable", async () => {
    assert.ok(retained); assert.ok(handover); const productId = retained.nursery.product.id;
    const preview = await fixture.preview({ sourceKind: "product", sourceId: productId, operation: "retire" }); await fixture.confirm(preview);
    const product = await retained.products.getProduct(fixture.owner, fixture.workspace.id, productId); assert.equal(product.product.status, "archived");
    const design = await retained.personalisation.get(fixture.owner, fixture.workspace.id, retained.design.template.id); assert.equal(design.permissions.canEdit, false); assert.match(design.permissions.blockedReason ?? "", /retired/iu); assert.equal(design.versions[0].id, retained.design.versions[0].id);
    const designOptions = await retained.personalisation.options(fixture.owner, fixture.workspace.id, { listingId: retained.listings.nursery }); assert.ok(!designOptions.listings.some((listing) => listing.id === retained.listings.nursery));
    const draft = await fixture.http.response("workspaces/[workspaceId]/listing-library", "POST", { productId, title: "Retired product must not create a new draft", requestKey: randomUUID() }); assert.equal(draft.status, 409);
    const map = await fixture.http.response("workspaces/[workspaceId]/products/[productId]/variants/[variantId]/supplier-mapping", "POST", { market: "GB", optionId: retained.option.option.id, printApprovalId: retained.print.approvalId }, fixture.owner, { productId, variantId: retained.nurseryVariant.id }); assert.equal(map.status, 409); assert.match(String((await map.json() as { error?: string }).error), /retir/iu);
    const order = await retained.receipts.get(fixture.owner, fixture.workspace.id, retained.current.orderId); assert.equal(order.order.id, retained.current.orderId);
    const file = await retained.proofService.productionFile(fixture.owner, fixture.workspace.id, retained.current.lineId, { versionId: retained.current.production.versionId }); assert.deepEqual(file.bytes, originalProduction);
    const history = await fixture.handovers.detail(fixture.owner, fixture.workspace.id, handover.handover.id); assert.equal(history.id, handover.handover.id); assert.ok((await fixture.handovers.download(fixture.owner, handover.downloadToken!)).bytes.length);
  });
  await t.test("variant retirement previews only listings offering that SKU, rather than every listing for its parent product", async () => {
    const product = fixture.catalogue.product, [selected, sibling] = product.variants; assert.ok(selected); assert.ok(sibling);
    async function draftFor(variantId: string, title: string) {
      return fixture.catalogue.library.create(fixture.owner, fixture.workspace.id, { requestKey: randomUUID(), title, productId: product.product.id, shopId: fixture.shopA.id, channel: "etsy", market: "GB", currency: "GBP", variants: product.variants.map((variant) => ({ variantId: variant.id, enabled: variant.id === variantId, pricingVersionId: null, priceOverrideMinor: null })) });
    }
    const affected = await draftFor(selected.id, "Kingfisher exact SKU impact"), unaffected = await draftFor(sibling.id, "Kingfisher other SKU remains independent");
    assert.deepEqual(affected.editor.variants.filter((item) => item.enabled).map((item) => item.variantId), [selected.id]); assert.deepEqual(unaffected.editor.variants.filter((item) => item.enabled).map((item) => item.variantId), [sibling.id]);
    const preview = await fixture.preview({ sourceKind: "variant", sourceId: selected.id, operation: "retire" });
    assert.ok(preview.preview.work.listingIds.includes(affected.listing.id)); assert.ok(!preview.preview.work.listingIds.includes(unaffected.listing.id));
    assert.ok(preview.preview.references.some((row) => row.listingId === affected.listing.id && row.kind === "draft")); assert.ok(!preview.preview.references.some((row) => row.listingId === unaffected.listing.id));
    await fixture.cancel(preview);
  });
  await t.test("retiring a digital parent blocks new packs and set sales while retaining released files and sold snapshots", async () => {
    const { owner, workspace, catalogue } = fixture, print = catalogue.scenes.print;
    let product = await catalogue.products.createProduct(owner, workspace.id, { name: "Kingfisher retired digital catalogue regression", type: "digital", artworkId: print.artworkId });
    product = await catalogue.products.addVariant(owner, workspace.id, product.product.id, { sku: "PP050-RETIRED-DIGITAL", status: "active" });
    const variant = product.variants[0], draft = await catalogue.library.create(owner, workspace.id, { requestKey: randomUUID(), title: "Kingfisher digital retirement history", productId: product.product.id, shopId: fixture.shopA.id, channel: "etsy", market: "GB", currency: "GBP" });
    const packs = createDigitalFilePackService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now }); assert.ok(print.approvalId);
    const files = [{ printApprovalId: print.approvalId, filename: "Kingfisher-approved-download.png" }], save = (expectedVersion: number, chosenFiles = files) => packs.save(owner, workspace.id, draft.listing.id, { expectedVersion, shopId: fixture.shopA.id, channel: "etsy", requestKey: randomUUID(), files: chosenFiles });
    const first = await save(0); assert.ok(first.current); assert.equal(first.current.validation.valid, true);
    const firstRelease = { revisionId: first.current.id, fingerprint: first.current.fingerprint, confirmed: true, requestKey: randomUUID() };
    const released = await packs.release(owner, workspace.id, draft.listing.id, firstRelease); assert.equal(released.effective?.id, first.current.id);
    const revisedFiles = files.map((file) => ({ ...file, filename: "Kingfisher-next-download.png" })), pending = await save(1, revisedFiles); assert.ok(pending.current); assert.equal(pending.pack?.currentRevision, 2);
    const sets = createCollectionService({ database: fixture.database.prisma, now: fixture.now }), components = [{ variantId: variant.id, quantity: 1, artworkVersionId: print.version.id }];
    let set = await sets.createSet(owner, workspace.id, { name: "Kingfisher digital historical set", sku: "PP050-RETIRED-DIGITAL-SET", requestKey: randomUUID(), components });
    set = await sets.setStatus(owner, workspace.id, set.set.id, { status: "active", version: 1, market: "GB" });
    const purchaseInput = { version: 1, market: "GB", quantity: 1, shopId: fixture.shopA.id, requestKey: randomUUID() }, purchased = await sets.recordTestPurchase(owner, workspace.id, set.set.id, purchaseInput);
    const impact = await fixture.preview({ sourceKind: "product", sourceId: product.product.id, operation: "retire" }); await fixture.confirm(impact);
    const retiredPack = await packs.get(owner, workspace.id, draft.listing.id); assert.equal(retiredPack.permissions.canEdit, false); assert.equal(retiredPack.permissions.canRelease, false); assert.match(retiredPack.permissions.blockedReason ?? "", /retired/iu); assert.equal(retiredPack.effective?.id, first.current.id);
    const newSetOptions = await sets.options(owner, workspace.id); assert.ok(!newSetOptions.products.some((item) => item.id === product.product.id)); assert.ok(!newSetOptions.variants.some((item) => item.id === variant.id));
    const historicalSetOptions = await sets.options(owner, workspace.id, { setId: set.set.id }); assert.equal(historicalSetOptions.variants.find((item) => item.id === variant.id)?.status, "archived"); assert.ok(historicalSetOptions.products.some((item) => item.id === product.product.id));
    const historicalSet = await sets.getSet(owner, workspace.id, set.set.id); assert.equal(historicalSet.permissions.canPurchase, false); assert.match(historicalSet.permissions.blockedReason ?? "", /retired/iu); assert.ok(historicalSet.purchases.some((item) => item.id === purchased.id));
    await assert.rejects(save(2, files.map((file) => ({ ...file, filename: "Must-not-create-a-new-revision.png" }))), status(409));
    await assert.rejects(packs.release(owner, workspace.id, draft.listing.id, { revisionId: pending.current.id, fingerprint: pending.current.fingerprint, confirmed: true, requestKey: randomUUID() }), status(409));
    const preserved = await packs.version(owner, workspace.id, draft.listing.id, first.current.id); assert.equal(preserved.current?.fingerprint, first.current.fingerprint); assert.equal(preserved.effective?.id, first.current.id);
    const file = first.current.manifest.files[0], download = await packs.download(owner, workspace.id, draft.listing.id, first.current.id, file.id); assert.equal(impactFileHash(download.bytes), file.checksum);
    assert.equal((await packs.release(owner, workspace.id, draft.listing.id, firstRelease)).effective?.id, first.current.id);
    assert.equal((await save(2, revisedFiles)).pack?.currentRevision, 2, "An unchanged historical pack save remains an idempotent read.");
    await assert.rejects(sets.previewSet(owner, workspace.id, { components }), status(409));
    await assert.rejects(sets.createSet(owner, workspace.id, { name: "Must not create another retired-product set", sku: "PP050-BLOCKED-RETIRED-SET", requestKey: randomUUID(), components }), status(409));
    await assert.rejects(sets.saveSetVersion(owner, workspace.id, set.set.id, { name: set.set.name, expectedVersion: 1, requestKey: randomUUID(), components: [{ ...components[0], quantity: 2 }] }), status(409));
    const eligibility = await sets.eligibility(owner, workspace.id, set.set.id, { version: 1, market: "GB" }); assert.equal(eligibility.productionReady, false); assert.ok(eligibility.blockers.some((blocker) => blocker.code === "retired_product" && blocker.sku === variant.sku));
    await assert.rejects(sets.setStatus(owner, workspace.id, set.set.id, { status: "active", version: 1, market: "GB" }), status(409));
    await assert.rejects(sets.recordTestPurchase(owner, workspace.id, set.set.id, { ...purchaseInput, requestKey: randomUUID() }), status(409));
    assert.equal((await sets.getOrderLine(owner, workspace.id, purchased.id)).snapshotHash, purchased.snapshotHash);
    assert.equal((await sets.recordTestPurchase(owner, workspace.id, set.set.id, purchaseInput)).id, purchased.id);
    const unchanged = await sets.saveSetVersion(owner, workspace.id, set.set.id, { name: set.set.name, expectedVersion: 1, requestKey: randomUUID(), components }); assert.equal(unchanged.set.currentVersion, 1); assert.equal(unchanged.current.id, set.current.id);
    assert.equal((await packs.get(owner, workspace.id, draft.listing.id)).pack?.currentRevision, 2); assert.equal(fixture.networkRequests(), 0);
  });
  await t.test("impact reads and confirmations enforce current workspace authority on direct requests", async () => {
    const id = journey.preview.preview.id;
    for (const actor of [fixture.stranger, fixture.reviewer, fixture.admin]) {
      const get = await fixture.http.response(catalogueImpactRoute + "/[previewId]", "GET", undefined, actor, { previewId: id }); assert.equal(get.status, 403);
      const confirm = await fixture.http.response(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: journey.preview.preview.fingerprint, requestKey: randomUUID(), confirmed: true }, actor, { previewId: id }); assert.equal(confirm.status, 403);
    }
    const foreign = await fixture.http.response(catalogueImpactRoute, "POST", { sourceKind: "template_version", sourceId: fixture.original.version.id, operation: "archive", requestKey: randomUUID() }, fixture.stranger, { workspaceId: fixture.foreignWorkspace.id }); assert.equal(foreign.status, 404);
    const anonymous = await fixture.http.response(catalogueImpactRoute + "/[previewId]", "GET", undefined, null, { previewId: id }); assert.equal(anonymous.status, 401);
    const crossOrigin = await fixture.http.response(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: journey.preview.preview.fingerprint, requestKey: randomUUID(), confirmed: true }, fixture.owner, { previewId: id }, "https://untrusted.example.test"); assert.equal(crossOrigin.status, 403);
    assert.equal(fixture.networkRequests(), 0);
  });
});
