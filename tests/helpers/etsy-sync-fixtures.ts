import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import { createEtsyConnectionService } from "../../lib/etsy/connections";
import { createEtsyCrypto } from "../../lib/etsy/crypto";
import { createEtsyProvider } from "../../lib/etsy/provider";
import { EtsyPublishError } from "../../lib/etsy/publish-provider";
import { EtsySyncConflictError, type EtsySyncCopyPatch, type EtsySyncSession, type EtsySyncSnapshot, type EtsySyncVariantPatch } from "../../lib/etsy/sync-provider";
import type { EtsySyncWithSession } from "../../lib/etsy-sync/policy";
import type { ListingEditorDetail } from "../../lib/listings/policy";
import { readyEtsyPublishingDraft, etsyPublishingConnectionFixture } from "./etsy-publishing-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Real approved prices, private media and a PP028 publication supply the common version. */
export async function readyEtsySyncCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readyEtsyPublishingDraft(context, shopId);
  const product = await retained.products.addVariant(context.actor, context.workspaceId, retained.product.product.id, { sku: "KINGFISHER-A3-UNFRAMED-SYNC", size: "A3", frame: "Unframed", finish: "Matt", status: "active" });
  const third = product.variants.find((variant) => variant.sku === "KINGFISHER-A3-UNFRAMED-SYNC")!; assert.ok(third);
  const price = await retained.pricing.create(context.actor, context.workspaceId, { variantId: third.id, market: "GB", requestKey: randomUUID(), costMode: "assumption", sourceReference: "PP029 illustrative GBP fixture assumptions only; no supplier order or live fee claim.", inputs: { currency: "GBP", itemPriceMinor: 2400, discountMinor: 0, buyerDeliveryMinor: 300, productionCostMinor: 700, shippingCostMinor: 400, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 900, minNetItemPriceMinor: 1700, maxDiscountBps: 1000, feeBasis: "net_item" } });
  const request = await retained.pricing.requestApproval(context.actor, context.workspaceId, price.profile.id, { revision: 1, dueDate: "2026-12-05", changeSummary: "Approve the third exact SKU price for a local three-variant sync fixture." });
  await retained.approvals.decide(context.actor, context.workspaceId, request.id, { titleVersion: request.titleVersion, pricingRevision: request.pricing!.revision, decision: "approved", reason: "Owner accepts these illustrative GBP assumptions." });
  const approvedThird = await retained.pricing.get(context.actor, context.workspaceId, price.profile.id); assert.ok(approvedThird.effective);
  const connection = await etsyPublishingConnectionFixture({ database: context.database, actor: context.actor, workspaceId: context.workspaceId, shopId, now: context.now ?? (() => new Date()) });
  const publisher = createEtsyPublishingService({ database: context.database, checkConnection: (actor, wid, id) => connection.connection.assertPublishAllowed(actor, wid, id), now: context.now });
  async function publish(draft: ListingEditorDetail) {
    const a4 = product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED")!;
    const discount = retained.approved.snapshot.variants.find((variant) => variant.id === a4.id)?.discountMinor ?? 0;
    const selections = draft.editor.variants.map((variant) => ({ ...variant, priceOverrideMinor: variant.variantId === a4.id ? 2400 + discount : variant.priceOverrideMinor }));
    if (!selections.some((variant) => variant.variantId === third.id)) selections.push({ variantId: third.id, enabled: true, pricingVersionId: approvedThird.effective!.id, priceOverrideMinor: null });
    const ready = await retained.library.save(context.actor, context.workspaceId, draft.listing.id, listingProfileSaveFields(draft, { variants: selections }));
    const reviewed = await retained.publication.get(context.actor, context.workspaceId, ready.listing.id); assert.deepEqual(reviewed.validation.blocking, []);
    const approved = await retained.publication.signoff(context.actor, context.workspaceId, ready.listing.id, { fingerprint: reviewed.fingerprint, requestKey: randomUUID(), note: "Owner accepts the exact PP029 common publication, including GBP24 A4 and all three offered SKUs." }); assert.ok(approved.currentApproval); assert.equal(approved.snapshot.variants.find((variant) => variant.id === a4.id)?.netPriceMinor, 2400);
    const queued = await publisher.enqueue(context.actor, context.workspaceId, ready.listing.id, { signoffId: approved.currentApproval.id, fingerprint: approved.fingerprint, requestKey: randomUUID(), confirmed: true });
    await createEtsyPublishingWorker({ database: context.database, storage: context.store.storage, withSession: connection.withSession, now: context.now }).runOnce();
    const published = await publisher.get(context.actor, context.workspaceId, queued.job.id); assert.equal(published.job.status, "published", JSON.stringify(published.job)); assert.ok(published.job.externalListingId);
    return { draft: ready, approved, published, remote: connection.remote.records.get(published.job.externalListingId)! };
  }
  const initial = await publish(retained.draft);
  async function another(title: string) { const prepared = await retained.another(title); return publish(prepared.draft); }
  return { ...retained, ...initial, product, third, connection, publisher, another };
}

/** Existing-live-listing field mutations, with independent uncertain outcomes. */
export function etsySyncRemoteFixture(publishing: Awaited<ReturnType<typeof etsyPublishingConnectionFixture>>) {
  const copy = <T,>(value: T): T => structuredClone(value);
  const attempts: { listingId: string; sku: string | null; field: string; expected: unknown; value: unknown }[] = [], writes: typeof attempts = [];
  const failures = new Map<string, { afterApply: boolean; kind: "retryable" | "outcome_unknown" }>();
  const reads: string[] = [];
  function record(id: string) { const found = publishing.remote.records.get(id); if (!found || found.listing.shopId !== publishing.context.externalShopId) throw new EtsySyncConflictError("identity_mismatch"); return found; }
  function summary(id: string) { const row = record(id), enabled = row.inventory.products.flatMap((product) => product.offerings.filter((offering) => offering.enabled)); row.listing.quantity = enabled.reduce((sum, offering) => sum + offering.quantity, 0); if (enabled.length) row.listing.priceMinor = Math.min(...enabled.map((offering) => offering.priceMinor)); }
  function variant(id: string, sku: string) { const rows = record(id).inventory.products.filter((product) => product.sku === sku); assert.equal(rows.length, 1, "A fixture operation names one exact Etsy SKU."); assert.equal(rows[0].offerings.length, 1); return rows[0]; }
  function snapshot(id: string): EtsySyncSnapshot { const row = record(id); return copy({ listing: row.listing, inventory: row.inventory, inventoryAvailable: true }); }
  const session: EtsySyncSession = {
    context: publishing.context,
    async read(id) { reads.push(id); return snapshot(id); },
    async patchCopy(id: string, patch: EtsySyncCopyPatch) {
      const row = record(id), attempt = { listingId: id, sku: null, field: patch.field, expected: patch.expected, value: patch.value }; attempts.push(copy(attempt));
      if (JSON.stringify(row.listing[patch.field]) !== JSON.stringify(patch.expected)) throw new EtsySyncConflictError("remote_changed", patch.field);
      if (patch.field === "tags") { assert.ok(Array.isArray(patch.value)); row.listing.tags = [...patch.value]; } else { assert.equal(typeof patch.value, "string"); row.listing[patch.field] = patch.value as string; }
      writes.push(copy(attempt)); return snapshot(id);
    },
    async patchVariant(id: string, patch: EtsySyncVariantPatch) {
      const row = record(id), attempt = { listingId: id, sku: patch.sku, field: patch.field, expected: patch.expected, value: patch.value }; attempts.push(copy(attempt));
      const product = row.inventory.products.find((product) => product.productId === patch.productId); if (!product) throw new EtsySyncConflictError("missing_variant", patch.field);
      if (product.sku !== patch.sku) throw new EtsySyncConflictError("identity_mismatch", patch.field); if (product.offerings.length !== 1) throw new EtsySyncConflictError("multiple_offerings", patch.field);
      const offering = product.offerings[0]; if (offering.offeringId !== patch.offeringId || offering.currency !== patch.currency) throw new EtsySyncConflictError("identity_mismatch", patch.field); if (!offering.enabled) throw new EtsySyncConflictError("variant_unavailable", patch.field);
      if (offering[patch.field] !== patch.expected) throw new EtsySyncConflictError("remote_changed", patch.field);
      const key = patch.sku + ":" + patch.field, failure = failures.get(key); failures.delete(key);
      if (failure && !failure.afterApply) throw new EtsyPublishError(failure.kind, "sync_variant");
      offering[patch.field] = patch.value; writes.push(copy(attempt)); summary(id);
      if (failure) throw new EtsyPublishError(failure.kind, "sync_variant");
      return snapshot(id);
    },
  };
  return { session, reads, attempts, writes, snapshot,
    setPrice(id: string, sku: string, minor: number) { variant(id, sku).offerings[0].priceMinor = minor; summary(id); },
    setStock(id: string, sku: string, quantity: number) { variant(id, sku).offerings[0].quantity = quantity; summary(id); },
    setDescription(id: string, description: string) { record(id).listing.description = description; },
    removeVariant(id: string, sku: string) { const row = record(id), removed = copy(variant(id, sku)); row.inventory.products = row.inventory.products.filter((product) => product.sku !== sku); summary(id); return removed; },
    fail(sku: string, field: "priceMinor" | "quantity", input: { afterApply: boolean; kind?: "retryable" | "outcome_unknown" }) { failures.set(sku + ":" + field, { afterApply: input.afterApply, kind: input.kind ?? "outcome_unknown" }); },
  };
}

/** The production encrypted-credential/lease wrapper surrounds only fake Etsy bytes. */
export function etsySyncConnectionFixture(context: SceneFixtureContext, publishing: Awaited<ReturnType<typeof etsyPublishingConnectionFixture>>) {
  const remote = etsySyncRemoteFixture(publishing), configuration = publishing.configuration;
  const syncProvider: NonNullable<Parameters<typeof createEtsyConnectionService>[0]["syncProvider"]> = { session(accessToken, sessionContext, hooks = {}) {
    assert.ok(accessToken.startsWith("424242.")); assert.equal(sessionContext.externalShopId, publishing.context.externalShopId);
    return new Proxy(remote.session, { get(target, key, receiver) { if (key === "context") return sessionContext; const member = Reflect.get(target, key, receiver) as unknown; if (typeof member !== "function") return member; return async (...args: unknown[]) => { await hooks.beforeRequest?.(); if (key !== "read" && (!hooks.grantedScopes?.includes("listings_w") || !configuration.deployment.approvedScopes.includes("listings_w"))) throw new EtsyPublishError("permission", "sync_session"); return Reflect.apply(member, target, args); }; } });
  } };
  const connection = createEtsyConnectionService({ database: context.database, configuration, provider: createEtsyProvider(configuration, { fetch: publishing.transport }), syncProvider, crypto: createEtsyCrypto(configuration.encryptionKey), now: context.now });
  const withSession: EtsySyncWithSession = (actor, wid, shopId, expected, work, guard) => connection.withSyncSession(actor, wid, shopId, expected, work, guard);
  return { connection, remote, withSession };
}
