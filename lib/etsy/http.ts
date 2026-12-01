import "server-only";

import { privateJson } from "@/lib/data/http";
import { EtsyConfigurationError } from "@/lib/etsy/config";
import { EtsyProviderError } from "@/lib/etsy/provider";
import { workspaceApiError } from "@/lib/workspaces/http";

export function etsyApiError(error: unknown) {
  if (error instanceof EtsyConfigurationError) return privateJson({ error: error.message }, 503);
  if (error instanceof EtsyProviderError) return privateJson({ error: error.message }, error.kind === "transient" ? 503 : 409);
  return workspaceApiError(error);
}
export function etsyConnectionPath(workspaceId: string, shopId: string) { return `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/connections`; }
