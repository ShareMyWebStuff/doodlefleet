import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { WorkspaceActor } from "@/lib/workspaces/access";

export type IntakeActor = WorkspaceActor;
type AccessDatabase = Pick<Prisma.TransactionClient, "user" | "intakeGrant">;
export class ServiceDeskError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "ServiceDeskError"; }
}

export async function verifiedIntakeAccount(database: Pick<Prisma.TransactionClient, "user">, actor: IntakeActor) {
  if (!actor.id || actor.emailVerified !== true || actor.banned || !["seller", "admin"].includes(actor.role ?? "")) throw new ServiceDeskError(403, "A verified account is required.");
  const current = await database.user.findUnique({ where: { id: actor.id }, select: { id: true, name: true, email: true, role: true, emailVerified: true, banned: true } });
  if (!current || !current.emailVerified || current.banned || !["seller", "admin"].includes(current.role)) throw new ServiceDeskError(403, "A verified account is required.");
  return current;
}

// Neither Admin nor a seller workspace role is a substitute for this named grant.
export async function requireIntakeAccess(database: AccessDatabase, actor: IntakeActor) {
  const current = await verifiedIntakeAccount(database, actor);
  const grant = await database.intakeGrant.findUnique({ where: { userId: current.id }, select: { active: true } });
  if (!grant?.active) throw new ServiceDeskError(403, "An explicit intake permission is required.");
  return current;
}

export async function hasIntakePermission(database: AccessDatabase, actor: IntakeActor): Promise<boolean> {
  try { await requireIntakeAccess(database, actor); return true; }
  catch (error) { if (error instanceof ServiceDeskError && error.status === 403) return false; throw error; }
}
