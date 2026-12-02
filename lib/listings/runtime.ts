import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createListingLibraryService } from "@/lib/listings/service";

export function getListingLibraryService() { return createListingLibraryService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
