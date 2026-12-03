import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { CustomerCaseError } from "./policy";
export function customerCaseApiError(error: unknown) { return error instanceof CustomerCaseError ? artworkJson({ error: error.message, field: error.field }, error.status) : workspaceApiError(error); }

