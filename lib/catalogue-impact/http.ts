import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { CatalogueImpactError } from "./policy";
export function catalogueImpactApiError(error: unknown) {
  if (error instanceof CatalogueImpactError) return artworkJson({ error: error.message, field: error.field, ...(error.currentImpact ? { currentImpact: error.currentImpact } : {}) }, error.status);
  return artworkApiError(error);
}
