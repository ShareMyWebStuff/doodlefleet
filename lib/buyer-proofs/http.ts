import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { orderReadinessApiError } from "@/lib/order-readiness/http";
import { BuyerProofError } from "./policy";
export function buyerProofApiError(error: unknown) { return error instanceof BuyerProofError ? artworkJson({ error: error.message, field: error.field }, error.status) : orderReadinessApiError(error); }
