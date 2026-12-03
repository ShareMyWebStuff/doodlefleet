import type { WorkspaceAccess, WorkspaceActor } from "@/lib/workspaces/access";
import type { ListingLibraryFilters } from "@/lib/listings/policy";

export const BULK_FIELDS = ["title", "description", "tags"] as const;
export type BulkField = typeof BULK_FIELDS[number];
export type BulkMode = "local" | "etsy";
export type BulkScope = "selected" | "page" | "filtered";
export type BulkStatus = "ready" | "excluded" | "applied" | "failed" | "requires_review" | "uncertain" | "queued" | "running";
export type BulkChanges = { title?: string; description?: string; tags?: string[] };
export type BulkFieldChange = { field: BulkField; before: string | string[]; after: string | string[]; action: "change" | "preserved" | "unchanged" };
export type BulkRemoteSnapshot = { reviewId: string; fingerprint: string; decisions: unknown[]; shopId: string; externalShopId: string; externalListingId: string; approvalId: string | null; [key: string]: unknown };
export type BulkRemoteResult = { status: BulkStatus; syncJobId?: string | null; message?: string; [key: string]: unknown };
export type BulkRemotePreview = { snapshot: BulkRemoteSnapshot | null; changes: { field: string; before: unknown; after: unknown }[]; exclusions: string[] };
export type BulkRemoteAdapter = {
 inspect(actor: WorkspaceActor, workspaceId: string, syncJobId: string): Promise<BulkRemoteResult>;
 preview(actor: WorkspaceActor, workspaceId: string, listingId: string, fields: BulkField[], requestKey: string): Promise<BulkRemotePreview>;
 apply(actor: WorkspaceActor, workspaceId: string, listingId: string, snapshot: BulkRemoteSnapshot, requestKey: string): Promise<BulkRemoteResult>;
 resume(actor: WorkspaceActor, workspaceId: string, syncJobId: string, operation: "retry" | "reconcile", requestKey: string): Promise<BulkRemoteResult>;
};
export type BulkItemSnapshot = { title: string; shopId: string | null; shopName: string; titleVersion: number; editorVersion: number; listingUpdatedAt: string; fields: BulkFieldChange[]; exclusions: string[]; remote: BulkRemoteSnapshot | null };
export type BulkListingItemRecord = { id: string; listingId: string; title: string; shopId: string | null; shopName: string; titleVersion: number; editorVersion: number; status: BulkStatus; changes: BulkFieldChange[]; exclusions: string[]; syncJobId: string | null; attempts: number; result: Record<string, unknown>; updatedAt: Date; listingHref: string; syncHref: string | null };
export type BulkCounts = Record<BulkStatus, number> & { total: number };
export type BulkListingSummary = { id: string; mode: BulkMode; scope: BulkScope; fingerprint: string; createdAt: Date; actorName: string; approved: boolean; count: number; shops: { id: string | null; name: string; count: number }[] };
export type BulkListingDetail = { access: WorkspaceAccess; batch: BulkListingSummary & { filters: ListingLibraryFilters; changes: BulkChanges; fields: BulkField[]; replaceOverrides: boolean; decision: { id: string; actorName: string; actorId: string; fingerprint: string; createdAt: Date } | null }; items: BulkListingItemRecord[]; counts: BulkCounts; permissions: { canApprove: boolean; canApply: boolean }; events: { id: string; itemId: string | null; action: string; actorName: string; outcome: string; createdAt: Date; details: Record<string, unknown> }[] };
export type BulkSelection = { access: WorkspaceAccess; scope: BulkScope; filters: ListingLibraryFilters; listingIds: string[]; count: number; shops: { id: string | null; name: string; count: number }[] };

export class BulkListingError extends Error { constructor(readonly field: string, message: string, readonly status = 400) { super(message); this.name = "BulkListingError"; } }
