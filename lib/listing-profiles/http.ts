import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { ListingProfileValidationError } from "@/lib/listing-profiles/policy";

export function listingProfileApiError(error: unknown) {
  if (error instanceof ListingProfileValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return artworkApiError(error);
}
