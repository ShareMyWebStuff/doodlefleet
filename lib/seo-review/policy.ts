import type { WorkspaceAccess } from "@/lib/workspaces/access";
export const SEO_FIELDS = ["title", "description", "tags"] as const;
export type SeoField = typeof SEO_FIELDS[number];
export type SeoCopy = { title: string; description: string; tags: string[] };
export type SeoValues = Partial<SeoCopy>;
export type SeoResearchRecord = { id: string; phrase: string; intent: string; source: string; sourceUrl: string | null; checkedAt: string | null; searchVolume: number | null; rank: number | null; metricSource: string | null; actorName: string; createdAt: Date };
export type SeoIssue = { field: string; code: string; message: string; fix: string; severity: "blocking" | "advisory"; origin: string; href?: string };
export type SeoContext = { shopId: string | null; shopName: string; channel: string | null; productName: string | null; variants: { id: string; size: string; frame: string | null; finish: string | null }[]; brief: { id: string; version: number; title: string } | null };
export type SeoReviewRecord = { id: string; fingerprint: string; current: SeoCopy; proposed: SeoValues; fields: SeoField[]; acceptedFields: SeoField[]; discardedFields: SeoField[]; blocking: SeoIssue[]; advisories: SeoIssue[]; publicationBlocking: SeoIssue[]; staleFields: SeoField[]; createdAt: Date; ruleSetVersion: string; canApply: boolean };
export type SeoSuggestionRecord = { id: string; fields: SeoField[]; status: "generating" | "completed" | "failed"; providerName: string; model: string; attempts: number; error: string | null; current: SeoCopy; proposed: SeoValues | null; context: SeoContext; research: SeoResearchRecord[]; createdAt: Date; updatedAt: Date; decisions: Partial<Record<SeoField, "accepted" | "discarded">>; review: SeoReviewRecord | null };
export type SeoListingReview = { access: WorkspaceAccess; listing: { id: string; title: string; titleVersion: number; editorVersion: number; canEdit: boolean }; current: SeoCopy; context: SeoContext; provider: { configured: boolean; name: string; model: string }; research: SeoResearchRecord[]; suggestions: SeoSuggestionRecord[]; briefs: { id: string; version: number; title: string }[] };
export type SeoSuggestionDetail = { access: WorkspaceAccess; listing: SeoListingReview["listing"]; current: SeoCopy; suggestion: SeoSuggestionRecord };
export class SeoReviewError extends Error { constructor(readonly field: string, message: string, readonly status = 400, readonly comparison?: SeoReviewRecord) { super(message); this.name = "SeoReviewError"; } }
