import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { HandoverConnection,HandoverJob,HandoverWork } from "./policy";
import { listingEditorHash } from "@/lib/listings/policy";
export const handoverJson=(value:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function handoverConnections(tx:Prisma.TransactionClient,wid:string):Promise<HandoverConnection[]>{
 const etsy=await tx.etsyShopConnection.findMany({where:{workspaceId:wid},select:{shopId:true,status:true,shop:{select:{name:true}}},orderBy:{shopId:"asc"}});
 const supplier=await tx.supplierAccountConnection.findMany({where:{workspaceId:wid},select:{id:true,status:true,accountReference:true},orderBy:{id:"asc"}});
 return [...etsy.map(row=>({id:`etsy:${row.shopId}`,kind:"etsy" as const,subjectId:row.shopId,name:row.shop.name,status:row.status})),...supplier.map(row=>({id:`supplier:${row.id}`,kind:"supplier" as const,subjectId:row.id,name:row.accountReference,status:row.status}))];
}
export async function handoverJobs(tx:Prisma.TransactionClient,wid:string):Promise<HandoverJob[]>{
 const statuses=["queued","running","held","needs_reconciliation","failed"];
 const [publish,receipts,supplier,dispatch]=await Promise.all([
 tx.etsyPublishJob.findMany({where:{workspaceId:wid,status:{in:statuses}},select:{id:true,status:true,requesterName:true,connectionId:true,createAttemptedAt:true,activationAttemptedAt:true}}),
 tx.etsyReceiptJob.findMany({where:{workspaceId:wid,status:{in:statuses}},select:{id:true,status:true,requesterName:true,connectionId:true}}),
 tx.supplierSubmissionIntent.findMany({where:{workspaceId:wid,status:{in:statuses}},select:{id:true,status:true,requesterName:true,connectionId:true,sendStartedAt:true}}),
 tx.etsyDispatchIntent.findMany({where:{workspaceId:wid,status:{in:statuses}},select:{id:true,status:true,requesterName:true,connectionId:true,sendStartedAt:true}})]);
 return [...publish.map(row=>({...row,id:`publish:${row.id}`,kind:"Etsy publication",inFlight:Boolean(row.createAttemptedAt||row.activationAttemptedAt)})),...receipts.map(row=>({...row,id:`receipts:${row.id}`,kind:"Etsy receipts",inFlight:row.status==="running"})),...supplier.map(row=>({...row,id:`supplier:${row.id}`,kind:"PrintShrimp submission",inFlight:Boolean(row.sendStartedAt)})),...dispatch.map(row=>({...row,id:`dispatch:${row.id}`,kind:"Etsy tracking",inFlight:Boolean(row.sendStartedAt)}))].map(row=>({id:row.id,kind:row.kind,status:row.status,requesterName:row.requesterName,connectionId:row.connectionId,inFlight:row.inFlight})).sort((a,b)=>a.id.localeCompare(b.id));
}
export async function handoverWork(tx:Prisma.TransactionClient,wid:string){
 const tasks=await tx.workspaceTask.findMany({where:{workspaceId:wid,status:{not:"completed"}},select:{id:true,title:true,status:true,assigneeId:true,assignee:{select:{name:true}},version:true},orderBy:{id:"asc"}});
 const cases=await tx.customerCase.findMany({where:{workspaceId:wid,status:{not:"resolved"}},select:{id:true,title:true,status:true,assigneeId:true,assigneeName:true,revision:true},orderBy:{id:"asc"}});
 return {tasks:tasks.map(row=>({kind:"task" as const,id:row.id,title:row.title,status:row.status,ownerId:row.assigneeId,ownerName:row.assignee?.name??null,version:String(row.version)})),cases:cases.map(row=>({kind:"case" as const,id:row.id,title:row.title,status:row.status,ownerId:row.assigneeId,ownerName:row.assigneeName,version:String(row.revision)}))};
}
export async function handoverMembers(tx:Prisma.TransactionClient,wid:string){const workspace=await tx.workspace.findUniqueOrThrow({where:{id:wid},select:{ownerId:true}});return (await tx.workspaceMembership.findMany({where:{workspaceId:wid,userId:{not:workspace.ownerId}},select:{userId:true,role:true,user:{select:{name:true,emailVerified:true,banned:true}}},orderBy:{userId:"asc"}})).map(row=>({id:row.userId,name:row.user.name,role:row.role}));}
export function handoverFingerprint(value:unknown){return listingEditorHash(value);}
export function jobWork(jobs:HandoverJob[],ownerId:string,ownerName:string):HandoverWork[]{return jobs.map(row=>({kind:"job",id:row.id,title:`${row.kind}${row.inFlight?" - remote outcome may require reconciliation":""}`,status:row.status,ownerId,ownerName,version:row.status}));}
