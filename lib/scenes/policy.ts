import "server-only";

import { createHash } from "node:crypto";
import { artworkFields, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const sceneFields = artworkFields;
export const sceneUuid = artworkUuid;
export const sceneText = artworkText;
export function sceneHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(value)).digest("hex"); }
export function sceneRevision(value: unknown) { return artworkInteger(value, "scene revision", 2_147_483_647, 1); }
export function sceneChecksum(value: unknown) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) throw new WorkspaceAccessError(400, "Provide the exact displayed scene output checksum.");
  return value;
}
export function sceneNotes(value: unknown) { return value === undefined || value === null || value === "" ? null : sceneText(value, "Scene review notes", 2000); }
export function scenePage(value: unknown) { return artworkInteger(typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1, "scene batches page", 1_000_000, 1); }
