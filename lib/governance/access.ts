import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export async function governanceAvailable(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public.governance_audits') IS NOT NULL AS present`;
  return rows[0]?.present === true;
}
export async function getGovernanceOwner(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId:string) {
  const person=await getVerifiedWorkspaceActor(tx,actor),access=await getWorkspaceAccess(tx,person,workspaceId);
  if(access.role!=="owner")throw new WorkspaceAccessError(403,"Only the workspace owner can manage retention or delegate activity history.");
  return {actor:person,access,grantId:null};
}
export async function getGovernanceAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId:string, at=new Date()) {
  const person=await getVerifiedWorkspaceActor(tx,actor),access=await getWorkspaceAccess(tx,person,workspaceId);
  if(access.role==="owner")return {actor:person,access,grantId:null};
  if(access.role!=="operator")throw new WorkspaceAccessError(403,"The owner must explicitly authorise activity history access.");
  const grant=await tx.governanceGrant.findFirst({where:{workspaceId,userId:person.id,action:"activity_read",revokedAt:null,expiresAt:{gt:at}},orderBy:[{createdAt:"desc"},{id:"desc"}]});
  if(!grant)throw new WorkspaceAccessError(403,"An active workspace activity-history grant is required.");
  return {actor:person,access,grantId:grant.id};
}
