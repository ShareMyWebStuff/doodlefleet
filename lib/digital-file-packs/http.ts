import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { DigitalFilePackError } from "./policy";
export function digitalFilePackApiError(error: unknown) {
  if (error instanceof DigitalFilePackError) return artworkJson({ error: error.message, field: error.field, issues: error.issues }, error.status);
  return artworkApiError(error);
}
