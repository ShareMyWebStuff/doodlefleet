import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { etsySyncApiError } from "@/lib/etsy-sync/http";
import { ScheduleValidationError } from "./policy";
export function scheduledListingApiError(error: unknown) {
  if (error instanceof ScheduleValidationError) return artworkJson({ error: error.message, field: error.field, ...(error.candidates.length ? { candidates: error.candidates } : {}) }, error.status);
  return etsySyncApiError(error);
}
