export type RestoreMismatch = { code: string; table?: string; relationship?: string; versionId?: string; fileId?: string; expected?: string | number; actual?: string | number };
export type RestoreTableManifest = { name: string; count: number; sha256: string };
export type RestoreRelationship = { name: string; table: string; columns: string[]; referencedTable: string; referencedColumns: string[]; match: string; count: number };
export type RestoreFile = { id: string; versionId: string | null; objectKey: string; filename: string; sha256: string; byteSize: number };
export type RestoreManifest = {
  format: "doodlefleet-private-backup-v1" | "peppypress-private-backup-v1"; backupId: string; workspaceId: string; createdAt: string;
  scope: { database: "complete-private-database"; privateFiles: "selected-workspace-completed-artwork-versions"; servesBusinessTraffic: false };
  schemaSha256: string; dataSha256: string; sourceDatabaseFingerprint: string;
  tables: RestoreTableManifest[]; relationships: RestoreRelationship[]; artworkVersionCount: number; files: RestoreFile[];
};
export type RestoreRehearsal = {
  id: string; workspaceId: string; actorId: string; actorName: string; backupId: string; manifestSha256: string;
  outcome: "passed" | "failed"; ranAt: Date; completedAt: Date;
  counts: { expectedTables: number; checkedTables: number; expectedRecords: number; actualRecords: number };
  relationships: { expected: number; checked: number; matchedEdges: number };
  assets: { expectedVersions: number; actualVersions: number; expectedFiles: number; matchedFiles: number };
  mismatches: RestoreMismatch[];
};
/** Workspace readers get scoped asset evidence and schema coverage, never
 * full-database record totals, aggregate digests or cross-tenant volumes. */
export type RestoreHistoryEntry = Omit<RestoreRehearsal, "counts" | "relationships" | "mismatches"> & {
  counts: { expectedTables: number; checkedTables: number };
  relationships: { expected: number; checked: number };
  mismatches: { code: string; table?: string; relationship?: string; versionId?: string; fileId?: string }[];
};
