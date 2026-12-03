import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { governanceAvailable } from "./access";
import type { ActivityOutcome } from "./policy";

export async function governanceContext(tx:Prisma.TransactionClient,workspaceId:string,actorId:string,at:Date) {
  // pg/Prisma Date parameters must be interpreted in UTC. A transaction-local
  // setting avoids a BST-dependent one-hour shift without changing the pool's
  // session or the calendar zone used for reporting.
  await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('peppypress.governance_workspace',${workspaceId},true),set_config('peppypress.governance_actor',${actorId},true),set_config('peppypress.governance_now',${at.toISOString()},true)`;
}
/** Only safe metadata is accepted: no event payload, buyer input, signed URL,
 * private object key, credentials or exception text enters the audit record. */
export async function appendGovernanceAudit(tx:Prisma.TransactionClient,input:{workspaceId:string;actor:{id:string;name:string};action:string;subjectType:string;subjectId:string;version?:string;outcome:ActivityOutcome;at:Date;requestKey?:string}) {
  if(!await governanceAvailable(tx))return null; // Earlier migration fixtures remain readable.
  const person=await getVerifiedWorkspaceActor(tx,{id:input.actor.id,emailVerified:true,role:"seller"});
  await getWorkspaceAccess(tx,person,input.workspaceId);
  for(const [value,max] of [[input.action,80],[input.subjectType,48],[input.subjectId,200],[input.version??"",160]] as const)if(value.length>max||value&&!/^[A-Za-z0-9:_.-]+$/u.test(value))throw new WorkspaceAccessError(400,"Use only safe audit identifiers and version references.");
  if(!input.action||!input.subjectType||!input.subjectId)throw new WorkspaceAccessError(400,"Record the action and exact audit subject.");
  if(!["requested","confirmed","failed","unknown","held"].includes(input.outcome))throw new WorkspaceAccessError(400,"Use a supported activity outcome.");
  await governanceContext(tx,input.workspaceId,person.id,input.at);
  if(input.requestKey){const prior=await tx.governanceAudit.findUnique({where:{workspaceId_requestKey:{workspaceId:input.workspaceId,requestKey:input.requestKey}}});if(prior){if(prior.actorId!==person.id||prior.action!==input.action||prior.subjectType!==input.subjectType||prior.subjectId!==input.subjectId||prior.version!==(input.version??null)||prior.outcome!==input.outcome)throw new WorkspaceAccessError(409,"This audit request key belongs to another exact action and outcome.");return prior;}}
  return tx.governanceAudit.create({data:{workspaceId:input.workspaceId,actorId:person.id,actorName:person.name,action:input.action,subjectType:input.subjectType,subjectId:input.subjectId,version:input.version,outcome:input.outcome,requestKey:input.requestKey,createdAt:input.at}});
}
