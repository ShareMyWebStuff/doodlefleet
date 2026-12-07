import "server-only";
import { privateJson } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { EtsyLifecycleProviderError } from "@/lib/etsy/lifecycle-provider";

export function etsyLifecycleApiError(error: unknown) {
  if (error instanceof EtsyLifecycleProviderError) return privateJson({ error: error.message, kind: error.kind }, error.kind === "retryable" ? 503 : 409);
  return workspaceApiError(error);
}
