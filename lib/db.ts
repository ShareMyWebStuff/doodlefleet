import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { createDatabaseClient } from "@/lib/prisma-client";
import { requiredEnvironment } from "@/lib/env";

const globalDatabase = globalThis as unknown as { doodlefleetPrisma?: PrismaClient };
let database: PrismaClient | undefined;

export function getDatabase(): PrismaClient {
  database ??= globalDatabase.doodlefleetPrisma ?? createDatabaseClient(requiredEnvironment("DATABASE_URL"));
  if (process.env.NODE_ENV !== "production") globalDatabase.doodlefleetPrisma = database;
  return database;
}
