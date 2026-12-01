import "server-only";
import { privateJson, sellerApiError } from "@/lib/data/http";
import { ServicePlanError } from "@/lib/service-plans/access";

export function servicePlanApiError(error: unknown): Response {
  return error instanceof ServicePlanError ? privateJson({ error: error.message }, error.status) : sellerApiError(error);
}
