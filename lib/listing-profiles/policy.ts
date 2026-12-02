import "server-only";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { LISTING_CHANNELS, LISTING_CURRENCIES, listingEditorFields, listingEditorHash, listingEditorId, listingEditorInteger, listingEditorTags, listingEditorText, listingEditorUuid } from "@/lib/listings/policy";

export const LISTING_PROFILE_FIELDS = ["description", "tags", "channel", "market", "currency"] as const;
export type ListingProfileField = typeof LISTING_PROFILE_FIELDS[number];
export type ListingProfileFields = { description?: string; tags?: string[]; channel?: string; market?: string; currency?: string };
export type ListingProfileValue = string | string[] | null;
export class ListingProfileValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "ListingProfileValidationError"; }
}
export type ListingProfileSummary = { id: string; name: string; currentVersion: number; createdAt: Date; updatedAt: Date };
export type ListingProfileVersionRecord = { id: string; number: number; name: string; fields: ListingProfileFields; actorId: string; actorName: string; createdAt: Date };
export type ListingProfileValues = Partial<Record<ListingProfileField, ListingProfileValue>>;
export type ListingProfileApplicationRecord = { editorVersion: number; id: string; profileId: string; versionId: string; version: number; listingId: string; fields: ListingProfileField[]; before: ListingProfileValues; after: ListingProfileValues; actorId: string; actorName: string; createdAt: Date };
export type ListingProfileListingRecord = { id: string; title: string; titleVersion: number; status: string; updatedAt: Date };
export type ListingProfileAppliedField = { field: ListingProfileField; version: number; versionId: string; appliedAt: Date; actorName: string };
export type ListingProfileAffectedDraft = { fieldVersions: ListingProfileAppliedField[]; earlierFields: ListingProfileField[]; listingId: string; title: string; status: string; versionId: string; version: number; currentVersion: number; earlierVersion: boolean; fields: ListingProfileField[]; actorName: string; appliedAt: Date };
export type ListingProfileDetail = { access: WorkspaceAccess; profile: ListingProfileSummary; current: ListingProfileVersionRecord; versions: ListingProfileVersionRecord[]; affectedDrafts: ListingProfileAffectedDraft[] };
export type ListingProfileCandidate = { field: ListingProfileField; current: ListingProfileValue; proposed: ListingProfileValue; included: boolean; blank: boolean; changed: boolean; applicable: boolean };
export type ListingProfilePreview = { access: WorkspaceAccess; profile: ListingProfileSummary; version: ListingProfileVersionRecord; listing: ListingProfileListingRecord; editorVersion: number; candidates: ListingProfileCandidate[]; fingerprint: string };
export type ListingProfileListing = { access: WorkspaceAccess; listing: ListingProfileListingRecord; profiles: ListingProfileSummary[]; applications: ListingProfileApplicationRecord[] };
export type ListingProfileApplyResult = { access: WorkspaceAccess; application: ListingProfileApplicationRecord; listing: ListingProfileListingRecord; editorVersion: number };

function validated<T>(field: string, operation: () => T): T {
  try { return operation(); } catch (error) { if (error instanceof WorkspaceAccessError) throw new ListingProfileValidationError(field, error.message, error.status); throw error; }
}
export function profileInput(value: unknown, allowed: readonly string[]) { return validated("form", () => listingEditorFields(value, allowed)); }
export function profileUuid(value: unknown, field: string) { return validated(field, () => listingEditorUuid(value, field)); }
export function profileId(value: unknown, field: string) { return validated(field, () => listingEditorId(value, field)); }
export function profileInteger(value: unknown, field: string, minimum = 1) { return validated(field, () => listingEditorInteger(value, field, minimum)); }
export function profileName(value: unknown) { return validated("name", () => listingEditorText(value, "name", 200)); }
export const profileHash = listingEditorHash;
export function profileFields(value: unknown): ListingProfileFields {
  const input = profileInput(value, LISTING_PROFILE_FIELDS), result: ListingProfileFields = {};
  for (const field of LISTING_PROFILE_FIELDS) {
    if (!Object.hasOwn(input, field)) continue;
    if (field === "tags") { result.tags = validated(field, () => listingEditorTags(input.tags)); continue; }
    const text = validated(field, () => listingEditorText(input[field], field, field === "description" ? 10000 : 16, true));
    if (field === "description") result.description = text;
    if (field === "channel") { if (text && !LISTING_CHANNELS.includes(text as typeof LISTING_CHANNELS[number])) throw new ListingProfileValidationError(field, "Choose a supported channel or leave the included value blank."); result.channel = text; }
    if (field === "market") { if (text && !/^[A-Za-z]{2}$/u.test(text)) throw new ListingProfileValidationError(field, "Use a two-letter market code or leave the included value blank."); result.market = text.toUpperCase(); }
    if (field === "currency") { if (text && !LISTING_CURRENCIES.includes(text as typeof LISTING_CURRENCIES[number])) throw new ListingProfileValidationError(field, "Choose a supported currency or leave the included value blank."); result.currency = text; }
  }
  return result;
}
export function profileSelection(value: unknown): ListingProfileField[] {
  if (!Array.isArray(value) || !value.length || value.length > LISTING_PROFILE_FIELDS.length || value.some((field) => typeof field !== "string" || !LISTING_PROFILE_FIELDS.includes(field as ListingProfileField)) || new Set(value).size !== value.length) throw new ListingProfileValidationError("fields", "Select each supported, nonblank changed profile field once.");
  return LISTING_PROFILE_FIELDS.filter((field) => value.includes(field));
}
export function profileValueBlank(value: ListingProfileValue | undefined) { return value === undefined || value === null || (typeof value === "string" ? !value.trim() : !value.length); }
