import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createCustomerCaseEvidenceService } from "./evidence";

export function getCustomerCaseEvidenceService() { return createCustomerCaseEvidenceService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
