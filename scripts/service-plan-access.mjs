import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { config } from "dotenv";

export class RepresentativeGrantError extends Error {}
export async function setServicePlanRepresentative(database, { engagementId, userId, email, action }) {
  if (!engagementId || !userId || !email || !["assign", "revoke"].includes(action)) throw new RepresentativeGrantError("Choose an engagement and an existing account by both user ID and email.");
  return database.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT id FROM service_engagements WHERE id=${engagementId} FOR UPDATE`;
    const engagement = await transaction.serviceEngagement.findUnique({ where: { id: engagementId }, include: { proposal: true, representativeGrant: true } });
    if (!engagement) throw new RepresentativeGrantError("No engagement matches that ID.");
    const user = await transaction.user.findFirst({ where: { id: userId, email: { equals: email.trim(), mode: "insensitive" } } });
    if (!user) throw new RepresentativeGrantError("No account matches that user ID and email.");
    if (action === "assign" && (!user.emailVerified || user.banned || !["seller", "admin"].includes(user.role))) throw new RepresentativeGrantError("Choose an existing verified, unbanned account.");
    if (action === "assign" && (user.id === engagement.merchantUserId || user.email.trim().toLowerCase() === engagement.proposal.merchantOwnerEmail)) throw new RepresentativeGrantError("The representative and named merchant must be different people.");
    const previous = engagement.representativeGrant;
    if (action === "revoke" && previous && previous.userId !== user.id) throw new RepresentativeGrantError("The current assignment belongs to a different account; choose that named account to revoke it.");
    if ((action === "assign" && previous?.active && previous.userId === user.id) || (action === "revoke" && !previous?.active)) return { changed: false };
    const at = new Date();
    await transaction.serviceRepresentativeGrant.upsert({ where: { engagementId }, create: { engagementId, userId: user.id, active: true, assignedAt: at, source: "operator-cli" },
      update: { userId: user.id, active: action === "assign", source: "operator-cli", ...(action === "assign" ? { assignedAt: at, revokedAt: null } : { revokedAt: at }) } });
    const pending = await transaction.servicePlanVersion.findMany({ where: { engagementId, status: "pending" }, select: { version: true } });
    await transaction.servicePlanVersion.updateMany({ where: { engagementId, status: "pending" }, data: { status: "superseded", updatedAt: at } });
    for (const item of pending) await transaction.servicePlanEvent.create({ data: { engagementId, version: item.version, event: "superseded", actorId: "operator-cli", actorName: "Operator CLI", details: { reason: "Representative assignment changed", previousRepresentativeId: previous?.userId ?? null }, createdAt: at } });
    await transaction.servicePlanEvent.create({ data: { engagementId, event: action === "assign" ? "representative_assigned" : "representative_revoked", actorId: "operator-cli", actorName: "Operator CLI", details: { previousRepresentativeId: previous?.userId ?? null, representativeId: user.id, source: "operator-cli" }, createdAt: at } });
    return { changed: true };
  });
}

async function main() {
  const [action, engagementFlag, engagementId, userFlag, userId, emailFlag, email, ...extra] = process.argv.slice(2);
  let database;
  try {
    if (!["assign", "revoke"].includes(action) || engagementFlag !== "--engagement-id" || userFlag !== "--user-id" || emailFlag !== "--email" || !engagementId || !userId || !email || extra.length) throw new RepresentativeGrantError("Usage: npm run service-plan:assign (or service-plan:revoke) -- --engagement-id <id> --user-id <id> --email <verified-email>");
    config({ path: [".env.local", ".env"], quiet: true });
    if (!process.env.DATABASE_URL) throw new RepresentativeGrantError("Set DATABASE_URL before changing the engagement assignment.");
    const { createDatabaseClient } = await import("../lib/prisma-client.ts");
    database = createDatabaseClient(process.env.DATABASE_URL);
    const result = await setServicePlanRepresentative(database, { engagementId, userId, email, action });
    console.log(result.changed ? "Engagement representative assignment changed. Workspace and intake permissions are unchanged." : "The assignment already has the requested state.");
  } catch (error) {
    console.error(error instanceof RepresentativeGrantError ? error.message : "Representative assignment failed; check database access and migrations.");
    process.exitCode = 1;
  } finally { await database?.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
