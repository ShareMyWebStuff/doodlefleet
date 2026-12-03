import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { ServicePlanError } from "@/lib/service-plans/access";
import { ServiceInvoiceError } from "@/lib/service-invoices/policy";

export function serviceInvoiceApiError(error: unknown) {
  if (error instanceof ServiceInvoiceError) return artworkJson({ error: error.message, field: error.field }, error.status);
  if (error instanceof ServicePlanError) return artworkJson({ error: error.message }, error.status);
  return workspaceApiError(error);
}
