import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function ebayPilotApiError(error: unknown) { return workspaceApiError(error); }
