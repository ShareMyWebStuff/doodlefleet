import { config } from "dotenv";
import { Pool } from "pg";

export function operatorDatabase() {
  config({ path: [".env.local", ".env"], quiet: true });
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for the intended target database.");
  return new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10_000 });
}
