import "server-only";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { PortfolioError } from "./workflow-policy";
export function portfolioApiError(error: unknown) { if (error instanceof PortfolioError) return artworkJson({ error: error.message, field: error.field }, error.status); return workspaceApiError(error); }
