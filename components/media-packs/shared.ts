import type { MediaPackItemRecord, MediaPackRevisionRecord } from "@/lib/media-packs/service";

export const mediaField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export const mediaButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
export const mediaKinds = { scene: "Room scene", detail: "Detail image", option: "Option image", "size-guide": "Size guide", "contents-guide": "Contents guide", "frame-guide": "Frame guide" } as const;
export type MediaKind = keyof typeof mediaKinds;
export type MediaDraft = Pick<MediaPackRevisionRecord, "heroId" | "requirements" | "items">;
export function mediaDraft(revision: MediaPackRevisionRecord): MediaDraft { return { heroId: revision.heroId, requirements: revision.requirements, items: revision.items }; }
export function orderedMedia(items: MediaPackItemRecord[], heroId: string | null) { return heroId ? [...items.filter((item) => item.id === heroId), ...items.filter((item) => item.id !== heroId)] : items; }
export function mediaPayload(draft: MediaDraft) {
  return { heroId: draft.heroId, requirements: draft.requirements, items: orderedMedia(draft.items, draft.heroId).map((item) => ({ id: item.id, kind: item.kind, altText: item.altText, source: item.source.kind === "scene" ? { kind: "scene", sceneRevisionId: item.source.sceneRevisionId } : { kind: "asset", assetId: item.source.assetId } })) };
}
export function mediaHeroKey(draft: MediaDraft) { const hero = draft.items.find((item) => item.id === draft.heroId); return hero ? `${hero.id}:${hero.source.kind}:${hero.source.sceneRevisionId ?? hero.source.assetId}:${hero.source.checksum}` : ""; }
export function mediaSourceFile(workspaceId: string, packId: string, source: MediaPackItemRecord["source"]) {
  if (source.kind === "scene" && source.scene) return `/api/workspaces/${workspaceId}/scene-images/${source.scene.batchId}/images/${source.scene.imageId}/revisions/${source.scene.revision}/file`;
  return `/api/workspaces/${workspaceId}/media-packs/${packId}/assets/${source.assetId}/file`;
}
export async function mediaResponse<T>(response: Response): Promise<T> { const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "The media pack could not be saved."); return data as T; }
