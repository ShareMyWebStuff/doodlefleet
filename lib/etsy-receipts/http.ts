import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { EtsyProviderError } from "@/lib/etsy/provider";
import { EtsyConfigurationError } from "@/lib/etsy/config";
import { EtsyCredentialError } from "@/lib/etsy/crypto";
import { workspaceApiError } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { EtsyReceiptValidationError } from "@/lib/etsy-receipts/policy";
export function etsyReceiptApiError(error:unknown){if(error instanceof EtsyReceiptValidationError)return artworkJson({error:error.message,field:error.field},error.status);if(error instanceof WorkspaceAccessError)return artworkJson({error:error.message},error.status);if(error instanceof EtsyConfigurationError)return artworkJson({error:"Etsy order reconciliation is unavailable. Check the deployment's Etsy app approval and connection configuration, then retry."},503);if(error instanceof EtsyCredentialError)return artworkJson({error:"The saved Etsy credentials could not be read securely. Check the deployment encryption key or reconnect this shop, then retry."},409);if(error instanceof EtsyProviderError)return artworkJson({error:error.message},["unauthorized","forbidden"].includes(error.kind)?403:503);return workspaceApiError(error);}
