import "server-only";
import type { WorkspaceAccess, WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorId, listingEditorText, listingEditorUuid } from "@/lib/listings/policy";

export type EtsyRemoteVariation = { variationId: string; sku: string | null; properties: { name: string; value: string }[] };
export type EtsyRemoteListing = { listingId: string; title: string; description?: string; tags?: string[]; url?: string; thumbnailUrl?: string; state: string; type: "physical" | "digital" | null; inventoryAvailable: boolean; variations: EtsyRemoteVariation[] };
export type EtsyFetchedListings = { shopId: string; shopName: string; externalShopId: string; externalShopName: string; generation: number; connectionId: string; listings: EtsyRemoteListing[] };
export type EtsyListingFetcher = (actor: WorkspaceActor, workspaceId: string, shopId: string) => Promise<EtsyFetchedListings>;
export type EtsyImportOutcome = "create" | "match" | "conflict" | "skip";
export type EtsyImportTarget = { listingId: string | null; productId: string | null; title: string; productName: string | null };
export type EtsyImportVariationPreview = EtsyRemoteVariation & { externalVariationId: string; proposedVariantId: string | null; productId: string | null; matchedBy: "external" | "sku" | null; reason: string };
export type EtsyImportItemRecord = { id: string; externalListingId: string; title: string; state: string; type: "physical" | "digital" | null; outcome: EtsyImportOutcome; reason: string; proposedTarget: EtsyImportTarget | null; candidates: EtsyImportTarget[]; variations: EtsyImportVariationPreview[]; fingerprint: string; status: "pending" | "applied" | "skipped"; resultListingId: string | null; appliedAt: Date | null };
export type EtsyImportBatchRecord = { id: string; shopId: string; shopName: string; externalShopId: string; externalShopName: string; source: "etsy" | "local_review"; createdAt: Date; actorName: string; total: number; applied: number; skipped: number; pending: number };
export type EtsyImportChoices = { products: { id: string; name: string; type: string; variants: { id: string; sku: string; size: string | null; frame: string | null; finish: string | null; status: string }[] }[]; listings: { id: string; title: string; productId: string | null; shopId: string | null; channel: string | null }[] };
export type EtsyImportBatchDetail = { access: WorkspaceAccess; batch: EtsyImportBatchRecord; items: EtsyImportItemRecord[]; choices: EtsyImportChoices };
export type EtsyImportShop = { id: string; name: string; externalShopId: string; externalShopName: string; generation: number };
export type EtsyImportOptions = { access: WorkspaceAccess; shops: EtsyImportShop[]; batches: EtsyImportBatchRecord[] };
export type EtsyExternalVariationRecord = { externalVariationId: string; sku: string | null; properties: { name: string; value: string }[]; variantId: string | null; productId: string | null; localSku: string | null; active: boolean; mapped: boolean };
export type EtsyExternalListingRecord = { id: string; listingId: string; shopId: string; shopName: string; externalShopId: string; externalShopName: string; externalListingId: string; title: string; productId: string | null; variations: EtsyExternalVariationRecord[]; unmappedCount: number; inventoryAvailable: boolean; needsMapping: boolean; reviewHref: string };
export type EtsyListingImportSummary = { access: WorkspaceAccess; listingId: string; links: EtsyExternalListingRecord[]; unmappedCount: number };
export type EtsyImportProductionEligibility = { access: WorkspaceAccess; linkId: string; externalListingId: string; externalVariationId: string; productId: string | null; variantId: string | null; market: string; digital: boolean; productionReady: boolean; blockers: { code: string; message: string; href: string }[] };

export class EtsyImportValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status,message); this.name = "EtsyImportValidationError"; }
}
function safe<T>(field: string, operation: () => T): T { try { return operation(); } catch(error) { if (error instanceof WorkspaceAccessError) throw new EtsyImportValidationError(field,error.message,error.status); throw error; } }
export function importFields(value: unknown, allowed: readonly string[]) { return safe("form",()=>listingEditorFields(value,allowed)); }
export function importUuid(value: unknown,field: string) { return safe(field,()=>listingEditorUuid(value,field)); }
export function importId(value: unknown,field: string) { return safe(field,()=>listingEditorId(value,field)); }
export function importText(value: unknown,field: string,max=200) { return safe(field,()=>listingEditorText(value,field,max)); }
export function externalId(value: unknown,field: string) { if (typeof value !== "string" || !/^[1-9]\d{0,18}$/u.test(value) || BigInt(value)>9_223_372_036_854_775_807n) throw new EtsyImportValidationError(field,`Use a valid Etsy ${field}.`); return value; }
export const importHash = listingEditorHash;
export type EtsyImportSelection = { action: "create" | "match" | "skip"; listingId: string | null; productId: string | null; variations: { externalVariationId: string; variantId: string | null }[] };
export function importSelection(value: unknown): EtsyImportSelection & { fingerprint: string; requestKey: string } {
  const input=importFields(value,["fingerprint","requestKey","action","listingId","productId","variations"]);
  if (typeof input.fingerprint!=="string" || !/^[a-f0-9]{64}$/u.test(input.fingerprint)) throw new EtsyImportValidationError("fingerprint","Open the current import preview before confirming.");
  if (!["create","match","skip"].includes(String(input.action))) throw new EtsyImportValidationError("action","Choose Create, Match or Skip explicitly.");
  if (!Array.isArray(input.variations) || input.variations.length>10000) throw new EtsyImportValidationError("variations","Provide the reviewed external variation selections.");
  const variations=input.variations.map((item)=>{ const fields=importFields(item,["externalVariationId","variantId"]); return {externalVariationId:externalId(fields.externalVariationId,"variationId"),variantId:fields.variantId===null?null:importUuid(fields.variantId,"variantId")}; });
  if (new Set(variations.map((item)=>item.externalVariationId)).size!==variations.length) throw new EtsyImportValidationError("variations","Choose each external variation once.");
  return {action:input.action as EtsyImportSelection["action"],listingId:input.listingId===null||input.listingId===undefined||input.listingId===""?null:importId(input.listingId,"listingId"),productId:input.productId===null||input.productId===undefined||input.productId===""?null:importUuid(input.productId,"productId"),variations,fingerprint:input.fingerprint,requestKey:importUuid(input.requestKey,"requestKey")};
}
