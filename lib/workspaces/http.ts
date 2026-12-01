import "server-only";

import { sellerApiError, privateJson } from "@/lib/data/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export function workspaceApiError(error: unknown) {
  if (error instanceof WorkspaceAccessError) return privateJson({ error: error.message }, error.status);
  return sellerApiError(error);
}

export function jsonObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new WorkspaceAccessError(400, "Provide a JSON object.");
  }
  return input as Record<string, unknown>;
}
