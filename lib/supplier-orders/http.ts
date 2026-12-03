import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { orderReadinessApiError } from "@/lib/order-readiness/http";
import { SupplierOrderError } from "./policy";
import { PrintShrimpOrderError } from "./provider";
export function supplierOrderApiError(error:unknown){if(error instanceof SupplierOrderError)return artworkJson({error:error.message,field:error.field},error.status);if(error instanceof PrintShrimpOrderError)return artworkJson({error:error.message},409);return orderReadinessApiError(error);}
