import type { createMediaPackService } from "../../lib/media-packs/service";
import type { createMediaAssetService } from "../../lib/media-packs/assets";

type PackService = ReturnType<typeof createMediaPackService>;
type AssetService = ReturnType<typeof createMediaAssetService>;
const holder = globalThis as typeof globalThis & { __peppypressMediaPackFixture?: PackService; __peppypressMediaAssetFixture?: AssetService };
export function setFixtureMediaPackServices(packs: PackService, assets: AssetService) { holder.__peppypressMediaPackFixture = packs; holder.__peppypressMediaAssetFixture = assets; }
export function getMediaPackService(): PackService { if (!holder.__peppypressMediaPackFixture) throw new Error("Install the private media pack fixture first."); return holder.__peppypressMediaPackFixture; }
export function getMediaAssetService(): AssetService { if (!holder.__peppypressMediaAssetFixture) throw new Error("Install the private media asset fixture first."); return holder.__peppypressMediaAssetFixture; }
