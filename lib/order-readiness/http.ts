import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { etsyReceiptApiError } from "@/lib/etsy-receipts/http";
import { OrderReadinessValidationError } from "@/lib/order-readiness/policy";
export function orderReadinessApiError(error:unknown){if(error instanceof OrderReadinessValidationError)return artworkJson({error:error.message,field:error.field},error.status);return etsyReceiptApiError(error);}
