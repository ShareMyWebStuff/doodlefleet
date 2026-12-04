import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createPortfolioService } from "./service";
export function getPortfolioService() { return createPortfolioService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
