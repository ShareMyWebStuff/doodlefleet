import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { SupplierConnectionValidationError } from "@/lib/supplier-connections/policy";
import { PrintShrimpProviderError } from "@/lib/supplier-connections/provider";
import { PrintShrimpConfigurationError } from "@/lib/supplier-connections/config";
import { PrintShrimpCredentialError } from "@/lib/supplier-connections/crypto";

export function supplierConnectionApiError(error: unknown) {
  if (error instanceof SupplierConnectionValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  if (error instanceof PrintShrimpProviderError) return artworkJson({ error: error.message, field: "connection" }, error.kind === "unauthorized" ? 400 : 502);
  if (error instanceof PrintShrimpConfigurationError) return artworkJson({ error: "Secure supplier connections are not configured. Ask the DoodleFleet administrator to enable credential storage." }, 503);
  if (error instanceof PrintShrimpCredentialError) return artworkJson({ error: "The saved supplier credential could not be read securely. Reconnect or ask the DoodleFleet administrator to check credential storage." }, 503);
  return artworkApiError(error);
}
