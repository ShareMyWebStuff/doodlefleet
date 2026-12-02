import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { ListingPublicationValidationError } from "@/lib/listing-publication/policy";
export function listingPublicationApiError(error: unknown) {
  if (error instanceof ListingPublicationValidationError) return artworkJson({ error: error.message, field: error.field, ...(error.currentReview ? { currentReview: error.currentReview, changedFields: error.changedFields } : {}) }, error.status);
  return artworkApiError(error);
}
