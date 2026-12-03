import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
/** This additional grant permits only the named shop's order-release view and
 * submission. It never changes PP003's ordinary buyer/credential permissions. */
export async function getSupplierOrderAccessInTransaction(tx:Prisma.TransactionClient,actor:WorkspaceActor,workspaceId:string,shopId:string,at=new Date()) {
  const person=await getVerifiedWorkspaceActor(tx,actor),access=await getWorkspaceAccess(tx,person,workspaceId);
  const shop=await tx.shop.findFirst({where:{id:shopId,workspaceId},select:{id:true}});
  if(!shop)throw new WorkspaceAccessError(404,"Shop not found in this workspace.");
  const workspace=await tx.workspace.findUniqueOrThrow({where:{id:workspaceId},include:{owner:true}}),owner=await getVerifiedWorkspaceActor(tx,workspace.owner);
  const ownerAccess=await getWorkspaceAccess(tx,owner,workspaceId);
  if(ownerAccess.role!=="owner")throw new WorkspaceAccessError(403,"The merchant owner is no longer authorised.");
  let grantId:string|null=null;
  if(access.role!=="owner") {
    if(access.role!=="operator")throw new WorkspaceAccessError(403,"An explicit shop fulfilment grant is required.");
    const grant=await tx.supplierFulfilmentGrant.findFirst({where:{workspaceId,shopId,userId:person.id,action:"submit_orders",revokedAt:null,expiresAt:{gt:at}},orderBy:{createdAt:"desc"}});
    if(!grant)throw new WorkspaceAccessError(403,"The owner must explicitly authorise this Operator for this shop's order release.");
    grantId=grant.id;
  }
  return {actor:person,access,owner,ownerAccess,grantId};
}
