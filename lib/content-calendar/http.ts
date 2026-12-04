import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { ScheduleValidationError } from "./time";
export function contentCalendarApiError(error:unknown){if(error instanceof ScheduleValidationError)return artworkJson({error:error.message,field:error.field,candidates:error.candidates},error.status);return workspaceApiError(error);}
