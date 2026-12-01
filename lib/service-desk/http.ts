import "server-only";
import { privateJson, sellerApiError } from "@/lib/data/http";
import { ServiceDeskError } from "@/lib/service-desk/access";

export function serviceDeskApiError(error: unknown): Response {
  return error instanceof ServiceDeskError ? privateJson({ error: error.message }, error.status) : sellerApiError(error);
}
