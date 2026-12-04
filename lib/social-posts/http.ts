import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function socialPostApiError(error:unknown){return workspaceApiError(error);}
