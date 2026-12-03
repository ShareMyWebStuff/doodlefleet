import "server-only";
import { artworkJson, artworkApiError } from "@/lib/artwork/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { BulkListingError } from "@/lib/bulk-listings/policy";
export function bulkListingApiError(error: unknown) {
  if (error instanceof BulkListingError) return artworkJson({ error: error.message, field: error.field }, error.status);
  if (error instanceof WorkspaceAccessError) return artworkJson({ error: error.message, ...("field" in error && typeof error.field === "string" ? { field: error.field } : {}) }, error.status);
  return artworkApiError(error);
}
