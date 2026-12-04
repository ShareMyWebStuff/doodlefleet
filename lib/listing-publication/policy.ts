import "server-only";
import type { DigitalPackManifest } from "@/lib/digital-file-packs/policy";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorInteger, listingEditorText, listingEditorUuid } from "@/lib/listings/policy";
import type { ListingEditorDetail } from "@/lib/listings/policy";
import type { PublicationRuleSettings, validateListingForPublication } from "@/lib/listing-publication/rules";

export type ListingPublicationContent = PublicationRuleSettings;
export const emptyListingPublicationContent: ListingPublicationContent = { taxonomyId: "", categoryName: "", whoMade: "", whenMade: "", isSupply: null, categoryAttributes: "", categoryAttributesReviewed: false, categoryAttributesReference: "", quantity: null, shippingProfileId: "", readinessStateId: "", imagePolicyBasis: "", imagePolicyReference: "", returnPolicyId: "", returnPolicyExemption: "" };
export type ListingPublicationSettingsRecord = { version: number; content: ListingPublicationContent; updatedAt: Date | null };
export type ListingPublicationValidation = ReturnType<typeof validateListingForPublication>;
export type ListingPublicationSnapshot = {
  schemaVersion: 1;
  brandGuide?: { id: string; number: number; title: string; datedOn: string; palette: string; voice: string; writingSample: string; permittedUses: string; fingerprint: string; href: string; publishedAt: string; reviewerName: string };
  digitalFiles?: { revisionId: string; number: number; fingerprint: string; manifest: DigitalPackManifest } | null;
  listing: { id: string; title: string; titleVersion: number; editorVersion: number; description: string; tags: string[]; product: { id: string; name: string; type: string } | null };
  destination: { shopId: string | null; shopName: string | null; channel: string | null; market: string; currency: string };
  settings: { version: number; content: ListingPublicationContent };
  delivery: { destinations: string | null; processingEstimate: string | null; revision: number };
  variants: { id: string; sku: string; size: string | null; frame: string | null; finish: string | null; status: string; pricingVersionId: string | null; priceOverrideMinor: number | null; currency: string; itemPriceMinor: number | null; discountMinor: number | null; netPriceMinor: number | null; valid: boolean }[];
  media: { packId: string | null; versionId: string | null; version: number | null; heroId: string | null; items: { id: string; kind: string; altText: string; position: number; checksum: string; width: number; height: number }[] };
};
export type ListingPublicationSignoffRecord = { id: string; approvalId: string; revision: number; fingerprint: string; ruleSetVersion: string; ruleSet: ListingPublicationValidation["ruleSet"]; snapshot: ListingPublicationSnapshot; validation: ListingPublicationValidation; actorId: string; actorName: string; note: string; createdAt: Date; isCurrent: boolean };
export type ListingPublicationReview = { access: WorkspaceAccess; detail: ListingEditorDetail; settings: ListingPublicationSettingsRecord; shopDelivery: ListingPublicationSnapshot["delivery"]; validation: ListingPublicationValidation; snapshot: ListingPublicationSnapshot; fingerprint: string; currentApproval: ListingPublicationSignoffRecord | null; history: ListingPublicationSignoffRecord[]; permissions: { canEdit: boolean; canSignoff: boolean } };

export class ListingPublicationValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400, readonly currentReview?: ListingPublicationReview, readonly changedFields: string[] = []) { super(status, message); this.name = "ListingPublicationValidationError"; }
}
export function publicationFields(value: unknown, allowed: readonly string[]) { try { return listingEditorFields(value, allowed); } catch { throw new ListingPublicationValidationError("form", "Provide only supported listing review fields."); } }
export function publicationInteger(value: unknown, field: string, minimum = 0) { try { return listingEditorInteger(value, field, minimum); } catch { throw new ListingPublicationValidationError(field, `Provide a valid ${field}.`); } }
export function publicationUuid(value: unknown, field: string) { try { return listingEditorUuid(value, field); } catch { throw new ListingPublicationValidationError(field, `Choose a valid ${field}.`); } }
export function publicationText(value: unknown, field: string, max = 4000) { try { return listingEditorText(value, field, max, true); } catch { throw new ListingPublicationValidationError(field, `Provide valid ${field} (at most ${max} characters).`); } }
export function publicationContent(value: unknown): ListingPublicationContent {
  const input = publicationFields(value, Object.keys(emptyListingPublicationContent)), content = { ...emptyListingPublicationContent };
  for (const field of ["taxonomyId", "categoryName", "whoMade", "whenMade", "categoryAttributes", "categoryAttributesReference", "shippingProfileId", "readinessStateId", "imagePolicyBasis", "imagePolicyReference", "returnPolicyId", "returnPolicyExemption"] as const) content[field] = publicationText(input[field] ?? "", field, ["categoryAttributes", "categoryAttributesReference", "imagePolicyReference", "returnPolicyExemption"].includes(field) ? 4000 : 300);
  if (input.isSupply !== null && input.isSupply !== undefined && typeof input.isSupply !== "boolean") throw new ListingPublicationValidationError("isSupply", "Record whether this is a supply, or leave it unanswered.");
  content.isSupply = input.isSupply as boolean | null ?? null;
  if (input.categoryAttributesReviewed !== undefined && typeof input.categoryAttributesReviewed !== "boolean") throw new ListingPublicationValidationError("categoryAttributesReviewed", "Record whether the category-specific attributes were checked.");
  content.categoryAttributesReviewed = input.categoryAttributesReviewed === true;
  content.quantity = input.quantity === null || input.quantity === undefined || input.quantity === "" ? null : publicationInteger(input.quantity, "quantity");
  return content;
}
export const publicationHash = listingEditorHash;

export type ListingPublicationSettings = ListingPublicationSettingsRecord;
export type ListingPublicationSignoff = ListingPublicationSignoffRecord;
