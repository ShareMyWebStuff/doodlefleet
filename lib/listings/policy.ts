import "server-only";
import { createHash } from "node:crypto";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { productFields, productUuid } from "@/lib/products/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import type { ListingVariantSelection } from "@/lib/listings/sources";
import type { ListingAssessment } from "@/lib/listings/assessment";
export type { ListingVariantSelection } from "@/lib/listings/sources";

export class ListingEditorValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "ListingEditorValidationError"; }
}
export const LISTING_CHANNELS = ["etsy", "shopify", "woocommerce"] as const;
export const LISTING_CURRENCIES = ["GBP", "EUR", "USD", "CAD", "AUD"] as const;
export type ListingChannel = typeof LISTING_CHANNELS[number];
export type ListingCurrency = typeof LISTING_CURRENCIES[number];
export type ListingEditorRecord = {
  version: number; productId: string | null; shopId: string | null; channel: ListingChannel | null;
  market: string; currency: ListingCurrency; description: string; tags: string[];
  variants: ListingVariantSelection[]; mediaPackVersionId: string | null;
};
export type ListingLibraryRecord = { id: string; title: string; titleVersion: number; status: string; ownerId: string; createdAt: Date; updatedAt: Date };
export type ListingEditorOptions = { access: WorkspaceAccess; products: { id: string; name: string; type: string; status?: string }[]; shops: { id: string; name: string; channel: string }[]; channels: readonly ListingChannel[] };
export type ListingEditorDetail = { access: WorkspaceAccess; listing: ListingLibraryRecord; editor: ListingEditorRecord; assessment: ListingAssessment; options: ListingEditorOptions; permissions: { canEdit: boolean } };
export type ListingLibraryFilters = { q: string; shopId: string | null; channel: ListingChannel | "unassigned" | null; completeness: "all" | "complete" | "incomplete"; page: number };
export type ListingLibraryResult = { access: WorkspaceAccess; records: { listing: ListingLibraryRecord; editor: ListingEditorRecord; assessment: ListingAssessment }[]; total: number; page: number; pageSize: 25; filters: ListingLibraryFilters };

export function listingEditorFields(value: unknown, allowed: readonly string[]) { try { return productFields(value, allowed); } catch { throw new ListingEditorValidationError("form", "Provide only the supported draft editor fields."); } }
export function listingEditorUuid(value: unknown, field: string) { try { return productUuid(value, field); } catch { throw new ListingEditorValidationError(field, `Choose a valid ${field}.`); } }
export function listingEditorId(value: unknown, field: string) { if (typeof value !== "string" || !value || value.length > 200 || /[\u0000-\u0020\u007f]/u.test(value)) throw new ListingEditorValidationError(field, `Choose a valid ${field}.`); return value; }
export function listingEditorText(value: unknown, field: string, maximum = 200, blank = false) {
  if (typeof value !== "string") throw new ListingEditorValidationError(field, `Enter ${field}.`);
  const text = value.normalize("NFC").replace(/\r\n?/gu, "\n").trim();
  if ((!blank && !text) || text.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw new ListingEditorValidationError(field, `${field} must use ${blank ? "at most" : "1 to"} ${maximum} characters.`);
  return text;
}
export function listingEditorInteger(value: unknown, field: string, minimum = 0, maximum = 2_147_483_000) { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new ListingEditorValidationError(field, `Use a whole-number ${field} between ${minimum} and ${maximum}.`); return value; }
export function listingEditorChoice<T extends string>(value: unknown, field: string, choices: readonly T[]): T { if (typeof value !== "string" || !choices.includes(value as T)) throw new ListingEditorValidationError(field, `Choose a supported ${field}.`); return value as T; }
export function listingEditorTags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) throw new ListingEditorValidationError("tags", "Use an array of at most 20 local draft tags.");
  const tags = value.map((tag) => listingEditorText(tag, "tag", 100));
  if (new Set(tags.map((tag) => tag.toLocaleLowerCase("en-GB"))).size !== tags.length) throw new ListingEditorValidationError("tags", "Use each draft tag once.");
  return tags;
}
export function listingEditorVariants(value: unknown): ListingVariantSelection[] {
  if (!Array.isArray(value) || value.length > 200) throw new ListingEditorValidationError("variants", "Choose at most 200 product variants.");
  const selections = value.map((item) => {
    const input = listingEditorFields(item, ["variantId", "enabled", "pricingVersionId", "priceOverrideMinor"]);
    if (typeof input.enabled !== "boolean") throw new ListingEditorValidationError("enabled", "Record whether this variant is offered in the draft.");
    return { variantId: listingEditorUuid(input.variantId, "variantId"), enabled: input.enabled, pricingVersionId: input.pricingVersionId === null || input.pricingVersionId === undefined || input.pricingVersionId === "" ? null : listingEditorUuid(input.pricingVersionId, "pricingVersionId"), priceOverrideMinor: input.priceOverrideMinor === null || input.priceOverrideMinor === undefined || input.priceOverrideMinor === "" ? null : listingEditorInteger(input.priceOverrideMinor, "priceOverrideMinor", 0, 1_000_000_000) };
  });
  if (new Set(selections.map((selection) => selection.variantId)).size !== selections.length) throw new ListingEditorValidationError("variantId", "Choose each product variant once.");
  return selections;
}
export function listingEditorHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export const emptyListingEditor: ListingEditorRecord = { version: 0, productId: null, shopId: null, channel: null, market: "GB", currency: "GBP", description: "", tags: [], variants: [], mediaPackVersionId: null };
