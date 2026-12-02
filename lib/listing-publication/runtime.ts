import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createListingPublicationService } from "@/lib/listing-publication/service";
export function getListingPublicationService() { return createListingPublicationService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
