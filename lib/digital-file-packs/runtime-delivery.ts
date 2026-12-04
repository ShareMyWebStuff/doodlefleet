import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createDigitalOrderService } from "./delivery";

export function getDigitalOrderService() { return createDigitalOrderService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
