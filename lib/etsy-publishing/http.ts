import "server-only";
import { EtsyPublishingValidationError } from "@/lib/etsy-publishing/policy";
import { etsyApiError } from "@/lib/etsy/http";
import { artworkJson } from "@/lib/artwork/http";
export function etsyPublishingApiError(error:unknown){if(error instanceof EtsyPublishingValidationError)return artworkJson({error:error.message,field:error.field},error.status);return etsyApiError(error);}
