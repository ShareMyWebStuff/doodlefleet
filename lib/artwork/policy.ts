import "server-only";

import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const ARTWORK_RIGHTS_FIELDS = ["holder", "basis", "permittedUses", "exclusivity", "merchantInvolvement", "aiDisclosure", "productionDisclosure", "reference", "referenceUrl", "briefId"] as const;
export type ArtworkRightsContent = Record<(typeof ARTWORK_RIGHTS_FIELDS)[number], string | null>;
export const ARTWORK_REQUIRED_RIGHTS = {
  holder: "Creator or rights holder", basis: "Ownership or licence basis", permittedUses: "Permitted uses",
  exclusivity: "Exclusivity", merchantInvolvement: "Merchant creative involvement",
  aiDisclosure: "AI disclosure", productionDisclosure: "Production disclosure",
} as const;

export function artworkFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new WorkspaceAccessError(400, "Provide only the fields supported by this artwork action.");
  return value as Record<string, unknown>;
}
export function artworkText(value: unknown, label: string, maximum = 200): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new WorkspaceAccessError(400, `${label} must contain between 1 and ${maximum} characters.`);
  return value.trim();
}
export function artworkId(value: unknown): string { return artworkText(value, "Artwork ID"); }
export function artworkUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(value)) throw new WorkspaceAccessError(400, `Provide a valid ${label}.`);
  return value.toLowerCase();
}
export function artworkInteger(value: unknown, label: string, maximum = 2_147_483_647, minimum = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new WorkspaceAccessError(400, `Provide a valid ${label}.`);
  return value;
}
export function normalizeArtworkRights(value: unknown): ArtworkRightsContent {
  const object = artworkFields(value, ARTWORK_RIGHTS_FIELDS);
  const result = Object.fromEntries(ARTWORK_RIGHTS_FIELDS.map((key) => {
    const value = object[key];
    return [key, value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim()) ? null : artworkText(value, key, key === "briefId" ? 200 : 4000)];
  })) as ArtworkRightsContent;
  if (result.referenceUrl) {
    try { const url = new URL(result.referenceUrl); if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error(); result.referenceUrl = url.href; }
    catch { throw new WorkspaceAccessError(400, "Use an http or https supporting-reference URL without credentials."); }
  }
  return result;
}
export function missingArtworkRights(content: ArtworkRightsContent): string[] {
  return Object.entries(ARTWORK_REQUIRED_RIGHTS).filter(([key]) => !content[key as keyof ArtworkRightsContent]).map(([, label]) => label);
}
