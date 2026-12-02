import "server-only";
import { getDatabase } from "@/lib/db";
import { createListingProfileService } from "@/lib/listing-profiles/service";

export function getListingProfileService() { return createListingProfileService({ database: getDatabase() }); }
