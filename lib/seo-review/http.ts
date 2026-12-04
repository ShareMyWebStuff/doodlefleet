import "server-only";
import { artworkJson, artworkApiError } from "@/lib/artwork/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { SeoReviewError } from "@/lib/seo-review/policy";
export function seoReviewApiError(error: unknown) {
  if (error instanceof SeoReviewError) return artworkJson({ error: error.message, field: error.field, ...(error.comparison ? { comparison: error.comparison } : {}) }, error.status);
  if (error instanceof WorkspaceAccessError) return artworkJson({ error: error.message, ...("field" in error && typeof error.field === "string" ? { field: error.field } : {}) }, error.status);
  return artworkApiError(error);
}
