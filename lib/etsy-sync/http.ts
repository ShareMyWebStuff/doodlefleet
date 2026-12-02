import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { etsyApiError } from "@/lib/etsy/http";
import { EtsyPublishError } from "@/lib/etsy/publish-provider";
import { EtsySyncConflictError } from "@/lib/etsy/sync-provider";
import { EtsySyncValidationError } from "@/lib/etsy-sync/policy";
export function etsySyncApiError(error:unknown){if(error instanceof EtsySyncValidationError)return artworkJson({error:error.message,field:error.field},error.status);if(error instanceof EtsySyncConflictError)return artworkJson({error:error.message,field:error.field,reason:error.reason},409);if(error instanceof EtsyPublishError)return artworkJson({error:error.message,field:error.field},error.kind==="permission"?403:error.kind==="retryable"?503:409);return etsyApiError(error);}
