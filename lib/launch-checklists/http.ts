import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { workspaceApiError } from "@/lib/workspaces/http";
import { LaunchChecklistValidationError } from "@/lib/launch-checklists/policy";
export function launchApiError(error:unknown){if(error instanceof LaunchChecklistValidationError)return artworkJson({error:error.message,field:error.field},error.status);if(error instanceof WorkspaceAccessError)return artworkJson({error:error.message},error.status);return workspaceApiError(error);}
