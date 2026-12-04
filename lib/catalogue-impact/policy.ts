import type { WorkspaceAccess } from "@/lib/workspaces/access";

export const IMPACT_SOURCE_KINDS = ["artwork_version", "template_version", "supplier_option", "product", "variant"] as const;
export type ImpactSourceKind = typeof IMPACT_SOURCE_KINDS[number];
export const IMPACT_OPERATIONS = ["replace", "archive", "delete", "retire", "withdraw"] as const;
export type ImpactOperation = typeof IMPACT_OPERATIONS[number];
export type ImpactInput = { sourceKind: ImpactSourceKind; sourceId: string; operation: ImpactOperation; replacementId?: string | null; reason?: string | null };
export type ImpactSource = { id: string; kind: ImpactSourceKind; title: string; version: number | null; href: string; parentId: string; state: string };
export type ImpactReference = {
  id: string; kind: "draft" | "active_listing" | "listing_history" | "file" | "print" | "variant" | "product" | "order" | "handover";
  title: string; href: string; reason: string; action: "regenerate" | "remap" | "retain" | "select_replacement" | "blocked";
  listingId?: string; sourceVersionId?: string; fingerprint: string;
};
export type ImpactGraph = {
  source: ImpactSource; replacement: ImpactSource | null; operation: ImpactOperation; reason: string | null;
  sourceFingerprint: string; replacementFingerprint: string | null;
  references: ImpactReference[]; blockers: string[]; notices: string[]; fingerprint: string;
  work: { sceneRevisionIds: string[]; printRevisionIds: string[]; supplierMappingIds: string[]; listingIds: string[] };
};
export type ImpactEffectRecord = { id: string; kind: string; sourceId: string; status: string; jobId: string | null; resultId: string | null; reason: string | null; href: string | null; createdAt: Date };
export type CatalogueImpactPreview = ImpactGraph & {
  id: string; workspaceId: string; status: string; actorName: string; createdAt: Date; confirmedAt: Date | null;
  canConfirm: boolean; effects: ImpactEffectRecord[];
};
export type CatalogueImpactDetail = { access: WorkspaceAccess; preview: CatalogueImpactPreview };
export class CatalogueImpactError extends Error {
  constructor(readonly field: string, message: string, readonly status = 400, readonly currentImpact?: CatalogueImpactDetail) { super(message); this.name = "CatalogueImpactError"; }
}
