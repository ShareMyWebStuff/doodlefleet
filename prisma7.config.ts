import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Match Next.js local precedence. Explicit process variables (including Railway)
// always win over files; schema generation itself does not connect to a DB.
config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
