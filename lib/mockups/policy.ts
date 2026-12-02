import "server-only";
import { createHash } from "node:crypto";
import { artworkFields, artworkId, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { normalizeMockupOpenings, type MockupOpening } from "@/lib/mockups/geometry";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export { artworkFields as mockupFields, artworkId as mockupId, artworkInteger as mockupInteger, artworkText as mockupText, artworkUuid as mockupUuid };
export function canonicalMockupJson(value: unknown): string {
  function canonical(entry: unknown): unknown { return Array.isArray(entry) ? entry.map(canonical) : entry && typeof entry === "object" ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, canonical(value)])) : entry; }
  return JSON.stringify(canonical(value));
}
export function mockupHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(value)).digest("hex"); }
export function mockupOpenings(value: unknown, source: { width: number; height: number }): MockupOpening[] {
  try { return normalizeMockupOpenings(value, source); }
  catch (error) { throw new WorkspaceAccessError(400, error instanceof Error ? error.message : "Check the named opening and its four inside corners."); }
}
export function mockupPage(value: unknown): number { return artworkInteger(typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1, "templates page", 1_000_000, 1); }
export function mockupOptionalId(value: unknown): string | null { return value === null || value === undefined || value === "" ? null : artworkUuid(value, "source asset ID"); }
