import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createMediaAssetService } from "../../lib/media-packs/assets";
import { createMediaPackService } from "../../lib/media-packs/service";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createShopRepository } from "../../lib/workspaces/shops";
import { approvedMediaScenes, mediaGuideImage } from "./media-pack-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Genuine pre-PP019 source chain, including an approved PP018 gallery. */
export async function approvedPersonalisationMediaBaseline(context: SceneFixtureContext) {
  const { database, store, actor, workspaceId, now } = context;
  const scenes = await approvedMediaScenes(context);
  const listing = await createDraftRepository(database).create(actor, workspaceId, { title: "Personalised T-Rex nursery print" });
  const shop = await createShopRepository(database).create(actor, workspaceId, { name: "CosyHousePrints" });
  const media = createMediaPackService({ database, storage: store.storage, now });
  const assets = createMediaAssetService({ database, storage: store.storage, now });
  let pack = await media.create(actor, workspaceId, { listingId: listing.id, shopId: shop.id, channel: "etsy", sceneRevisionId: scenes.batch.images[0].current.id });
  const bytes = await mediaGuideImage("detail"); const upload = await assets.beginUpload(actor, workspaceId, pack.pack.id, { requestKey: randomUUID(), filename: "Print texture detail.png", contentType: "image/png", byteSize: bytes.length }); store.upload(upload.upload.url, bytes); const detail = await assets.completeUpload(actor, workspaceId, pack.pack.id, { assetId: upload.assetId });
  pack = await media.save(actor, workspaceId, pack.pack.id, { revision: pack.current.number, heroId: pack.current.heroId, requirements: pack.current.requirements, items: [{ id: pack.current.heroId, kind: "scene", altText: "Finished T-Rex nursery print in a private room scene", source: { kind: "scene", sceneRevisionId: scenes.batch.images[0].current.id } }, { id: randomUUID(), kind: "detail", altText: "Fine print texture and illustration detail", source: { kind: "asset", assetId: detail.id } }] });
  assert.equal(pack.checks.ready, true); pack = await media.approve(actor, workspaceId, pack.pack.id, { revision: pack.current.number, inspectedGallery: true }); assert.equal(pack.versions.length, 1);
  return { scenes, print: scenes.print, listing, shop, media, assets, detailAsset: detail, pack, approved: await media.lookup(actor, workspaceId, listing.id, { shopId: shop.id, channel: "etsy", version: 1 }) };
}
