import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { PricingValidationError } from "@/lib/pricing/policy";
import { PricingCalculationError } from "@/lib/pricing/calculations";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export function pricingApiError(error: unknown) {
  if (error instanceof PricingValidationError || error instanceof PricingCalculationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return artworkApiError(error);
}
export function pricingQuery(url: URL, field: string, fallback = "") {
  if (url.searchParams.getAll(field).length > 1) throw new WorkspaceAccessError(400, `Provide ${field} only once.`);
  return url.searchParams.get(field) ?? fallback;
}
