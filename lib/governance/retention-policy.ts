import type { WorkspaceAccess } from "@/lib/workspaces/access";

export const GOVERNANCE_DATA_CLASSES = ["abandoned_artwork_uploads", "artwork_versions", "customer_cases", "financial_records", "marketing_consent", "marketing_deliveries"] as const;
export type GovernanceDataClass = typeof GOVERNANCE_DATA_CLASSES[number];
export const RETENTION_CLASSES: Record<GovernanceDataClass, { label: string; days: number; canDelete: boolean; reason: string }> = {
  abandoned_artwork_uploads: { label: "Abandoned artwork uploads", days: 30, canDelete: true, reason: "Expired staging uploads only. A 24-hour recovery period, active completion leases, completed versions and explicit holds protect the file." },
  artwork_versions: { label: "Artwork versions", days: 365, canDelete: false, reason: "Retained: immutable master versions, rights history and downstream references require a separately reviewed disposal process. This policy cannot delete them." },
  customer_cases: { label: "Customer cases", days: 365, canDelete: false, reason: "Retained: order, incident, replacement and decision evidence may remain relevant. This policy documents a hold and does not delete case records or evidence." },
  financial_records: { label: "Financial records", days: 365, canDelete: false, reason: "Retained: immutable transaction observations and allocations require a separately reviewed financial-record disposal process. This policy cannot delete them." },
  marketing_consent: { label: "Marketing consent and contact details", days: 365, canDelete: true, reason: "Redacts ended marketing contact details and private consent evidence after the cutoff. Active consent, pending verification, unresolved deliveries and documented holds protect the records. Minimal suppression references, withdrawal records and safe audit facts remain." },
  marketing_deliveries: { label: "Marketing delivery private payloads", days: 90, canDelete: true, reason: "Redacts private recipient and message payloads from old terminal marketing deliveries. Queued, in-flight and uncertain outcomes stay on hold. Safe delivery references, status, times and minimal suppression records remain; transactional email is unaffected." },
};
export type RetentionCandidate = { subjectId: string; eligible: boolean; reason: string };
export type RetentionPreviewDTO = {
  id: string; dataClass: GovernanceDataClass; createdAt: Date; policyDays: number; cutoffDate: string;
  candidates: RetentionCandidate[]; eligibleCount: number; protectedCount: number;
  eligibleRecordCount: number; eligibleFileCount: number; protectedRecordCount: number; protectedFileCount: number;
};
export type RetentionDeletionDTO = {
  id: string; previewId: string; status: "pending" | "completed" | "failed"; createdAt: Date; completedAt: Date | null;
  items: { subjectId: string; status: "deleted" | "held" | "failed"; reason: string }[];
};
export type RetentionDTO = {
  access: WorkspaceAccess;
  policies: { dataClass: GovernanceDataClass; days: number; canDelete: boolean; reason: string }[];
  holds: { id: string; dataClass: GovernanceDataClass; subjectId: string; reason: string; actorName: string; createdAt: Date }[];
  previews: RetentionPreviewDTO[]; deletions: RetentionDeletionDTO[];
};
