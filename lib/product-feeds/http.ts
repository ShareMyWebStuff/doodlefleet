import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function productFeedApiError(error: unknown) { return workspaceApiError(error); }
