import { mockupPaperAspect, type MockupRatio } from "@/lib/mockups/geometry";

export const SCENE_MAX_EDGE = 2400;
export const SCENE_RATIO_TOLERANCE = 0.005;
export type SceneAssignment = { openingId: string; printApprovalId: string };
export type SceneRenderSettings = { kind: "scene"; templateVersionId: string; assignments: SceneAssignment[]; maxEdge: 2400; format: "png" };

export function compatibleSceneRatio(source: { width: number; height: number }, ratio: Pick<MockupRatio, "family" | "orientation">) {
  return Number.isSafeInteger(source.width) && Number.isSafeInteger(source.height) && source.width > 0 && source.height > 0 && Math.abs((source.width / source.height) / mockupPaperAspect(ratio) - 1) <= SCENE_RATIO_TOLERANCE;
}
export function scenePaperRatioMatches(ratio: Pick<MockupRatio, "family" | "orientation">, width: number, height: number) { return compatibleSceneRatio({ width, height }, ratio); }
