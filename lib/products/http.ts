import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { ProductValidationError } from "@/lib/products/policy";

export function productApiError(error: unknown) {
  if (error instanceof ProductValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return artworkApiError(error);
}
