import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { config } from "dotenv";

export class IntakeGrantError extends Error {}

export async function setIntakePermission(database, { userId, email, action }) {
  if (!userId || !email || !["grant", "revoke"].includes(action)) throw new IntakeGrantError("Choose an existing account by user ID and email, and grant or revoke intake access.");
  return database.$transaction(async (transaction) => {
    // A stable advisory key also serialises first-time grants without locking
    // account rows or interfering with merchant workspace provisioning.
    // Service operations share-lock the grant row until their request finishes.
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'peppypress:intake:' + userId}, 0))::text`;
    const user = await transaction.user.findFirst({ where: { id: userId, email: { equals: email.trim(), mode: "insensitive" } } });
    if (!user) throw new IntakeGrantError("No account matches that user ID and email.");
    if (action === "grant" && (!user.emailVerified || user.banned || !["seller", "admin"].includes(user.role))) throw new IntakeGrantError("A verified, unbanned account is required before granting intake access.");
    const existing = await transaction.intakeGrant.findUnique({ where: { userId } });
    if ((action === "grant" && existing?.active) || (action === "revoke" && !existing?.active)) return { changed: false };
    const at = new Date();
    await transaction.intakeGrant.upsert({ where: { userId }, create: { userId, active: true, grantedAt: at, source: "operator-cli" }, update: { active: action === "grant", ...(action === "grant" ? { grantedAt: at, revokedAt: null } : { revokedAt: at }) } });
    await transaction.intakeGrantAudit.create({ data: { userId, event: action === "grant" ? "granted" : "revoked", source: "operator-cli", createdAt: at } });
    return { changed: true };
  });
}

async function main() {
  const [action, userFlag, userId, emailFlag, email, ...extra] = process.argv.slice(2);
  let database;
  try {
    if (!["grant", "revoke"].includes(action) || userFlag !== "--user-id" || emailFlag !== "--email" || !userId || !email || extra.length) throw new IntakeGrantError("Usage: npm run intake:grant (or intake:revoke) -- --user-id <existing-id> --email <verified-email>");
    config({ path: [".env.local", ".env"], quiet: true });
    if (!process.env.DATABASE_URL) throw new IntakeGrantError("Set DATABASE_URL before changing intake access.");
    const { createDatabaseClient } = await import("../lib/prisma-client.ts");
    database = createDatabaseClient(process.env.DATABASE_URL);
    const result = await setIntakePermission(database, { userId, email, action });
    console.log(result.changed ? `Intake permission ${action === "grant" ? "granted" : "revoked"}. Platform and workspace roles are unchanged.` : "The intake permission already has the requested state.");
  } catch (error) {
    console.error(error instanceof IntakeGrantError ? error.message : "Intake permission change failed; check database access and migrations.");
    process.exitCode = 1;
  } finally { await database?.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
