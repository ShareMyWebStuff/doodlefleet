import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { cancellationHash } from "./policy";
/** No new-column SELECTs on the genuine predecessor migration boundary. */
export async function cancellationTables(tx:Prisma.TransactionClient){const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public.order_cancellation_lines') IS NOT NULL AS present`;return Boolean(rows[0]?.present);}
export async function cancellationQuantities(tx:Prisma.TransactionClient,wid:string,orderId:string){if(!await cancellationTables(tx))return {quantities:new Map<string,number>(),fingerprint:cancellationHash([]),records:[]};const rows=await tx.orderCancellationLine.findMany({where:{workspaceId:wid,cancellation:{orderId}},include:{cancellation:{select:{id:true,createdAt:true}}},orderBy:[{cancellation:{createdAt:"asc"}},{id:"asc"}]}),quantities=new Map<string,number>();for(const row of rows)quantities.set(row.lineId,(quantities.get(row.lineId)??0)+row.quantity);return {quantities,fingerprint:cancellationHash(rows.map((row)=>({id:row.id,lineId:row.lineId,quantity:row.quantity,cancellationId:row.cancellationId}))),records:rows};}
export async function supplierSubmissionPayload(tx:Prisma.TransactionClient,intentId:string){if(!await cancellationTables(tx))return null;return tx.supplierSubmissionPayload.findUnique({where:{intentId}});}
