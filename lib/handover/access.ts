import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor,getWorkspaceAccess,WorkspaceAccessError,type WorkspaceActor } from "@/lib/workspaces/access";
export async function handoverAvailable(tx:Prisma.TransactionClient){const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public.handover_packages') IS NOT NULL AS present`;return rows[0]?.present===true;}
export async function getHandoverAccess(tx:Prisma.TransactionClient,actor:WorkspaceActor,wid:string,at=new Date()){
 const person=await getVerifiedWorkspaceActor(tx,actor),access=await getWorkspaceAccess(tx,person,wid);
 if(access.role==="owner")return{actor:person,access,grantId:null};
 if(access.role!=="operator")throw new WorkspaceAccessError(403,"The owner must explicitly authorise workspace handover management.");
 const grant=await tx.handoverGrant.findFirst({where:{workspaceId:wid,userId:person.id,revokedAt:null,expiresAt:{gt:at}},orderBy:[{createdAt:"desc"},{id:"desc"}]});
 if(!grant)throw new WorkspaceAccessError(403,"An active workspace handover grant is required.");
 return{actor:person,access,grantId:grant.id};
}
