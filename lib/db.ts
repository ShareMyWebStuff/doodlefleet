import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { createDatabaseClient } from "@/lib/prisma-client";
import { requiredEnvironment } from "@/lib/env";

const globalDatabase = globalThis as unknown as { peppypressPrisma?: PrismaClient };
let database: PrismaClient | undefined;

export function getDatabase(): PrismaClient {
  database ??= globalDatabase.peppypressPrisma ?? createDatabaseClient(requiredEnvironment("DATABASE_URL"));
  if (process.env.NODE_ENV !== "production") globalDatabase.peppypressPrisma = database;
  return database;
}
