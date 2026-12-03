import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getSupplierOrderAccessInTransaction } from "@/lib/supplier-orders/access";
export async function getOrderCancellationAccess(tx:Prisma.TransactionClient,actor:WorkspaceActor,wid:string,orderId:string,at=new Date()){
 await getWorkspaceAccess(tx,actor,wid);const order=await tx.order.findFirst({where:{id:orderId,workspaceId:wid},include:{shop:true,etsyReceipt:{include:{transactions:true}}}});if(!order?.etsyReceipt)throw new WorkspaceAccessError(404,"This order has no retained Etsy receipt.");const scope=await getSupplierOrderAccessInTransaction(tx,actor,wid,order.shopId,at);return {...scope,order,receipt:order.etsyReceipt};
}
