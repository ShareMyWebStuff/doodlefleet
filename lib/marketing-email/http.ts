import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function marketingEmailApiError(error: unknown) { return workspaceApiError(error); }
