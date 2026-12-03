import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createOrderReadinessService } from "@/lib/order-readiness/service";
export function getOrderReadinessService(){return createOrderReadinessService({database:getDatabase(),fetchBuyerDetails:async(actor,workspaceId,shopId,receiptId)=>{const connection=getEtsyConnectionService(),context=await connection.assertReceiptReadAllowed(actor,workspaceId,shopId);return connection.withOrderDetailsSession(actor,workspaceId,shopId,context,(session)=>session.getBuyerDetails(receiptId));}});}
