import "server-only";
import { etsyApiError } from "@/lib/etsy/http";
import { artworkJson } from "@/lib/artwork/http";
import { EtsyImportValidationError } from "@/lib/etsy-imports/policy";

export function etsyImportApiError(error:unknown) {
  if(error instanceof EtsyImportValidationError) return artworkJson({error:error.message,field:error.field},error.status);
  return etsyApiError(error);
}
