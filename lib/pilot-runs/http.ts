import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { PilotRunValidationError } from "@/lib/pilot-runs/policy";
import { workspaceApiError } from "@/lib/workspaces/http";

export function pilotRunApiError(error: unknown) {
  if (error instanceof PilotRunValidationError) {
    return artworkJson({ error: error.message, field: error.field }, error.status);
  }
  return workspaceApiError(error);
}
