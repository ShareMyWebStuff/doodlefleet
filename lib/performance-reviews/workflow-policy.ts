import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { PerformanceMetrics } from "./policy";

export const RENEWAL_DECISIONS = ["not_recorded", "renew", "adjust", "pause", "end"] as const;
export const REVIEW_ACTION_STATUSES = ["open", "in_progress", "completed"] as const;
export type ReviewCommentary = { rangeReview: string; retentionReview: string; renewalDecision: typeof RENEWAL_DECISIONS[number]; renewalNotes: string };
export type ReviewPerson = { id: string; name: string; role: "owner" | "operator" };
export type ReviewAction = { id: string; description: string; ownerId: string; ownerName: string; ownerActive: boolean; dueDate: string; status: typeof REVIEW_ACTION_STATUSES[number]; createdAt: string; updatedAt: string; completedAt: string | null; completedByName: string | null };
export type ReviewAgreement = { engagementId: string; version: number; acceptedAt: string; href: string; canOpen?: boolean };
export type PerformanceReviewRecord = { id: string; workspaceId: string; shopId: string; shopName: string; month: string; currency: string; timeZone: string; cutoff: string; revision: number; fingerprint: string; createdAt: string; updatedAt: string; updatedByName: string; lastSharedVersion: number };
export type PerformanceReviewSnapshot = { review: PerformanceReviewRecord; metrics: PerformanceMetrics; commentary: ReviewCommentary; actions: ReviewAction[]; agreements: ReviewAgreement[] };
export type PerformanceReviewVersion = { number: number; draftRevision: number; cutoff: string; fingerprint: string; sharedAt: string; sharedByName: string; href: string };
export type PerformanceReviewDetail = PerformanceReviewSnapshot & { access: WorkspaceAccess; people: ReviewPerson[]; versions: PerformanceReviewVersion[]; selectedVersion: (PerformanceReviewVersion & { snapshot: PerformanceReviewSnapshot }) | null; permissions: { canEdit: boolean; canRefresh: boolean; canShare: boolean } };
export type PerformanceReviewList = { access: WorkspaceAccess; shops: { id: string; name: string }[]; reviews: (PerformanceReviewRecord & { outstandingActions: number; href: string })[] };
export type PerformanceReviewOptions = { access: WorkspaceAccess; shops: { id: string; name: string }[]; people: ReviewPerson[]; timeZone: string };
export class PerformanceReviewError extends Error {
  constructor(readonly field: string, message: string, readonly status = 400) { super(message); this.name = "PerformanceReviewError"; }
}
