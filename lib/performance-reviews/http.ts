import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { PerformanceMetricsError } from "./policy";
import { PerformanceReviewError } from "./workflow-policy";
export function performanceReviewApiError(error: unknown) {
  if (error instanceof PerformanceReviewError || error instanceof PerformanceMetricsError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return workspaceApiError(error);
}
