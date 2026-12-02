import "server-only";

import { artworkFields, artworkUuid } from "@/lib/artwork/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { SCENE_MAX_EDGE, type SceneAssignment, type SceneRenderSettings } from "@/lib/scenes/geometry";

export { SCENE_MAX_EDGE, SCENE_RATIO_TOLERANCE, compatibleSceneRatio, scenePaperRatioMatches, type SceneAssignment, type SceneRenderSettings } from "@/lib/scenes/geometry";

// Assignment order follows the immutable template's opening order. It is part
// of the render identity together with the exact approved print IDs.
export function normalizeSceneRenderSettings(value: unknown): SceneRenderSettings {
  const input = artworkFields(value, ["kind", "templateVersionId", "assignments", "maxEdge", "format"]);
  if (input.kind !== "scene" || input.maxEdge !== SCENE_MAX_EDGE || input.format !== "png" || !Array.isArray(input.assignments) || input.assignments.length < 1 || input.assignments.length > 10) throw new WorkspaceAccessError(400, "Choose one to ten opening assignments for a 2400-pixel PNG scene.");
  const templateVersionId = artworkUuid(input.templateVersionId, "saved template version ID"); const seen = new Set<string>();
  const assignments = input.assignments.map((value) => {
    const assignment = artworkFields(value, ["openingId", "printApprovalId"]);
    if (typeof assignment.openingId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/u.test(assignment.openingId) || seen.has(assignment.openingId)) throw new WorkspaceAccessError(400, "Assign every named frame opening once.");
    seen.add(assignment.openingId);
    return { openingId: assignment.openingId, printApprovalId: artworkUuid(assignment.printApprovalId, "approved print ID") };
  });
  return { kind: "scene", templateVersionId, assignments, maxEdge: SCENE_MAX_EDGE, format: "png" };
}
export function createSceneRenderSettings(templateVersionId: string, assignments: SceneAssignment[]): SceneRenderSettings {
  return normalizeSceneRenderSettings({ kind: "scene", templateVersionId, assignments, maxEdge: SCENE_MAX_EDGE, format: "png" });
}
