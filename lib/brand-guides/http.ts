import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function brandGuideApiError(error:unknown){return workspaceApiError(error);}
