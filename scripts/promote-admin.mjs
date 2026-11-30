import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { config } from "dotenv";

export class PromotionError extends Error {}

export async function promoteAdmin(prisma, { userId, email }) {
  if (!userId || !email) throw new PromotionError("Choose an existing account by both user ID and email.");
  return prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findFirst({ where: { id: userId, email: { equals: email.trim(), mode: "insensitive" } } });
    if (!user) throw new PromotionError("No account matches that user ID and email.");
    if (!user.emailVerified) throw new PromotionError("Verify this account's email before promoting it.");
    if (user.role === "admin") {
      return { changed: false };
    }
    if (user.role !== "seller") throw new PromotionError("The existing account has an unexpected role; investigate before changing it.");
    const changed = await transaction.user.updateMany({ where: { id: user.id, role: "seller" }, data: { role: "admin" } });
    if (changed.count === 0) return { changed: false };
    await transaction.session.deleteMany({ where: { userId: user.id } });
    await transaction.adminRoleAudit.create({ data: { id: randomUUID(), userId: user.id, previousRole: user.role, newRole: "admin", source: "operator-cli" } });
    return { changed: true };
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== "--user-id" || args[2] !== "--email") {
    console.error("Usage: npm run auth:promote -- --user-id <existing-id> --email <verified-email>");
    process.exitCode = 1;
  } else {
    let prisma;
    try {
      config({ path: [".env.local", ".env"], quiet: true });
      if (!process.env.DATABASE_URL) throw new PromotionError("Set DATABASE_URL before promoting an account.");
      const { createDatabaseClient } = await import("../lib/prisma-client.ts");
      prisma = createDatabaseClient(process.env.DATABASE_URL);
      const result = await promoteAdmin(prisma, { userId: args[1], email: args[3] });
      console.log(result.changed ? "Account promoted to admin. Existing sessions revoked; sign in again." : "This account is already an admin; no changes made.");
    } catch (error) {
      console.error(error instanceof PromotionError ? error.message : "Promotion failed; check database access and migrations.");
      process.exitCode = 1;
    } finally {
      await prisma?.$disconnect();
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => {
    console.error("Promotion failed; check database configuration and client setup.");
    process.exitCode = 1;
  });
}
