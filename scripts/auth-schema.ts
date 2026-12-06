import type { PrismaClient } from "../generated/prisma/client";
import { createDoodleFleetAuth } from "../lib/auth/config";

// Generation only: Better Auth introspects configured fields/plugins through
// the adapter without opening a database or sending mail. Never serve this.
export const auth = createDoodleFleetAuth({
  database: {} as PrismaClient,
  baseURL: "http://localhost:3000",
  secret: "schema-generation-only-not-a-runtime-secret-please-never-use",
  sendEmail: async () => { throw new Error("Schema generation cannot send email."); },
});
