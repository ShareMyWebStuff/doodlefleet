import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { getDatabase } from "@/lib/db";
import { createBuyerProofService } from "./service";
export function getBuyerProofService(configuration: { database?: PrismaClient; storage?: ArtworkStorage } = {}) {
  return createBuyerProofService({ database: configuration.database ?? getDatabase(), storage: configuration.storage ?? createR2ArtworkStorage() });
}
