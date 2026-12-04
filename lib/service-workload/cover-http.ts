import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { ServiceCoverError } from "./cover-policy";
export function serviceCoverApiError(error:unknown){return error instanceof ServiceCoverError?artworkJson({error:error.message},error.status):workspaceApiError(error);}
