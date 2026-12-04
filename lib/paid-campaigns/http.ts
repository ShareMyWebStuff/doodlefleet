import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
export function paidCampaignApiError(error: unknown) { return workspaceApiError(error); }
