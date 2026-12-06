import type { createMediaPackService } from "../../lib/media-packs/service";
import type { createMediaAssetService } from "../../lib/media-packs/assets";

type PackService = ReturnType<typeof createMediaPackService>;
type AssetService = ReturnType<typeof createMediaAssetService>;
const holder = globalThis as typeof globalThis & { __doodlefleetMediaPackFixture?: PackService; __doodlefleetMediaAssetFixture?: AssetService };
export function setFixtureMediaPackServices(packs: PackService, assets: AssetService) { holder.__doodlefleetMediaPackFixture = packs; holder.__doodlefleetMediaAssetFixture = assets; }
export function getMediaPackService(): PackService { if (!holder.__doodlefleetMediaPackFixture) throw new Error("Install the private media pack fixture first."); return holder.__doodlefleetMediaPackFixture; }
export function getMediaAssetService(): AssetService { if (!holder.__doodlefleetMediaAssetFixture) throw new Error("Install the private media asset fixture first."); return holder.__doodlefleetMediaAssetFixture; }
