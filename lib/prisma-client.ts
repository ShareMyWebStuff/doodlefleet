import { SequentialPrismaPg } from "@/lib/prisma-pg";
import { PrismaClient } from "@/generated/prisma/client";

/** Server/operator composition root; never import this into a client component. */
export function createDatabaseClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    adapter: new SequentialPrismaPg({
      connectionString: databaseUrl,
      max: 10,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    }),
  });
}
