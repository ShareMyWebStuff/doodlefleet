import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { AssignedWorkError } from "@/lib/assigned-client-work/policy";
import { workspaceApiError } from "@/lib/workspaces/http";

export function assignedClientWorkApiError(error: unknown) {
  if (error instanceof AssignedWorkError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return workspaceApiError(error);
}
