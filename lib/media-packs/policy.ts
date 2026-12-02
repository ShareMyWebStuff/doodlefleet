import "server-only";

import { createHash } from "node:crypto";
import { artworkFields, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const mediaFields = artworkFields;
export const mediaUuid = artworkUuid;
export const mediaText = artworkText;
export type MediaRequirements = { framed: boolean; personalised: boolean; requireSizeGuide: boolean; requireContentsGuide: boolean; requireFrameGuide: boolean };
export type MediaKind = "scene" | "detail" | "option" | "size-guide" | "contents-guide" | "frame-guide";
export const MEDIA_KINDS: readonly MediaKind[] = ["scene", "detail", "option", "size-guide", "contents-guide", "frame-guide"];
// Hash the exact JSON representation retained by Prisma, including ISO dates
// in owner-review evidence, before applying stable object-key ordering.
export function mediaHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export function mediaRevision(value: unknown) { return artworkInteger(value, "media pack revision", 2_147_483_647, 1); }
export function mediaRequirements(value: unknown): MediaRequirements {
  const input = mediaFields(value, ["framed", "personalised", "requireSizeGuide", "requireContentsGuide", "requireFrameGuide"]);
  if (Object.keys(input).length !== 5 || Object.values(input).some((entry) => typeof entry !== "boolean")) throw new WorkspaceAccessError(400, "Record whether framing, personalisation and each supporting guide apply to this listing.");
  return { framed: input.framed as boolean, personalised: input.personalised as boolean, requireSizeGuide: input.framed === true || input.requireSizeGuide === true, requireContentsGuide: input.requireContentsGuide as boolean, requireFrameGuide: input.requireFrameGuide as boolean };
}
export function defaultMediaRequirements(): MediaRequirements { return { framed: false, personalised: false, requireSizeGuide: false, requireContentsGuide: false, requireFrameGuide: false }; }
export function mediaAlt(value: unknown) { if (value === "") return ""; return mediaText(value, "Image alt text", 1000); }
export function mediaNotes(value: unknown) { return value === undefined || value === null || value === "" ? null : mediaText(value, "Personalised hero review notes", 2000); }
export function mediaChecksum(value: unknown) { if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) throw new WorkspaceAccessError(400, "Use this exact image's displayed checksum."); return value; }
export function mediaChannel(value: unknown): "etsy" { if (value !== "etsy") throw new WorkspaceAccessError(400, "Select Etsy as this local media destination."); return "etsy"; }
export function mediaPage(value: unknown) { return artworkInteger(typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1, "media packs page", 1_000_000, 1); }
