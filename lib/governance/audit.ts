import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { governanceAvailable } from "./access";
import type { ActivityOutcome } from "./policy";
import { currentRepresentative, planEngagementSelect } from "@/lib/service-plans/access";

export async function governanceContext(tx:Prisma.TransactionClient,workspaceId:string,actorId:string,at:Date) {
  // pg/Prisma Date parameters must be interpreted in UTC. A transaction-local
  // setting avoids a BST-dependent one-hour shift without changing the pool's
  // session or the calendar zone used for reporting.
  await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('peppypress.governance_workspace',${workspaceId},true),set_config('peppypress.governance_actor',${actorId},true),set_config('peppypress.governance_now',${at.toISOString()},true)`;
}
/** Only safe metadata is accepted: no event payload, buyer input, signed URL,
 * private object key, credentials or exception text enters the audit record. */
type GovernanceAuditInput={workspaceId:string;actor:{id:string;name:string};action:string;subjectType:string;subjectId:string;version?:string;outcome:ActivityOutcome;at:Date;requestKey?:string};
export async function appendGovernanceAudit(tx:Prisma.TransactionClient,input:GovernanceAuditInput) {
  if(!await governanceAvailable(tx))return null; // Earlier migration fixtures remain readable.
  const person=await getVerifiedWorkspaceActor(tx,{id:input.actor.id,emailVerified:true,role:"seller"});
  await getWorkspaceAccess(tx,person,input.workspaceId);
  return appendVerifiedAudit(tx,input,person);
}
/** A cover lead may record only their own exact, authorised handover event.
 * This authorises no history query or other merchant-workspace operation. */
export async function appendServiceCoverGovernanceAudit(tx:Prisma.TransactionClient,input:GovernanceAuditInput) {
  if(!await governanceAvailable(tx))return null;
  const person=await getVerifiedWorkspaceActor(tx,{id:input.actor.id,emailVerified:true,role:"seller"});
  if(!input.requestKey || !["workspace_cover","workspace_cover_lead_grant"].includes(input.subjectType))throw new WorkspaceAccessError(403,"An exact cover audit subject is required.");
  if(!(input.subjectType==="workspace_cover" ? ["cover_created","cover_revoked"] : ["cover_lead_granted","cover_lead_revoked"]).includes(input.action))throw new WorkspaceAccessError(403,"This action is outside cover audit authority.");
  const event=await tx.workspaceCoverEvent.findUnique({where:{workspaceId_requestKey:{workspaceId:input.workspaceId,requestKey:input.requestKey}}});
  if(!event || event.actorId!==person.id || event.action!==input.action || event.fingerprint!==input.version || event.outcome!==input.outcome || event.createdAt.getTime()!==input.at.getTime() || (input.subjectType==="workspace_cover" ? event.coverId : event.leadGrantId)!==input.subjectId)throw new WorkspaceAccessError(403,"The audit must match the current authenticated cover event.");
  const workspace=await tx.workspace.findUnique({where:{id:input.workspaceId},select:{ownerId:true}});
  if(!workspace)throw new WorkspaceAccessError(403,"The cover workspace is unavailable.");
  const owner=workspace?.ownerId===person.id && person.role==="seller";
  if(!owner){
    if(input.subjectType!=="workspace_cover" || !["cover_created","cover_revoked"].includes(input.action))throw new WorkspaceAccessError(403,"Only the owner may audit a cover-lead delegation.");
    const cover=await tx.workspaceCover.findFirst({where:{id:input.subjectId,workspaceId:input.workspaceId,engagementId:event.engagementId},select:{leadGrantId:true,engagementId:true}});
    const grant=cover?.leadGrantId ? await tx.workspaceCoverLeadGrant.findFirst({where:{id:cover.leadGrantId,workspaceId:input.workspaceId,engagementId:event.engagementId,userId:person.id,grantedById:workspace?.ownerId,revokedAt:null,expiresAt:{gt:input.at}},select:{id:true}}) : null;
    const engagement=grant ? await tx.serviceEngagement.findUnique({where:{id:event.engagementId},select:planEngagementSelect}) : null;
    const source=engagement ? await tx.serviceRepresentativeGrant.findFirst({where:{engagementId:engagement.id,userId:person.id,active:true,revokedAt:null},select:{userId:true}}) : null;
    if(!grant || !engagement || engagement.workspaceId!==input.workspaceId || currentRepresentative(engagement)?.id!==person.id || !source)throw new WorkspaceAccessError(403,"A current owner-delegated representative is required for this exact cover event.");
  }
  return appendVerifiedAudit(tx,input,person);
}
async function appendVerifiedAudit(tx:Prisma.TransactionClient,input:GovernanceAuditInput,person:{id:string;name:string}) {
  for(const [value,max] of [[input.action,80],[input.subjectType,48],[input.subjectId,200],[input.version??"",160]] as const)if(value.length>max||value&&!/^[A-Za-z0-9:_.-]+$/u.test(value))throw new WorkspaceAccessError(400,"Use only safe audit identifiers and version references.");
  if(!input.action||!input.subjectType||!input.subjectId)throw new WorkspaceAccessError(400,"Record the action and exact audit subject.");
  if(!["requested","confirmed","failed","unknown","held"].includes(input.outcome))throw new WorkspaceAccessError(400,"Use a supported activity outcome.");
  await governanceContext(tx,input.workspaceId,person.id,input.at);
  if(input.requestKey){const prior=await tx.governanceAudit.findUnique({where:{workspaceId_requestKey:{workspaceId:input.workspaceId,requestKey:input.requestKey}}});if(prior){if(prior.actorId!==person.id||prior.action!==input.action||prior.subjectType!==input.subjectType||prior.subjectId!==input.subjectId||prior.version!==(input.version??null)||prior.outcome!==input.outcome)throw new WorkspaceAccessError(409,"This audit request key belongs to another exact action and outcome.");return prior;}}
  return tx.governanceAudit.create({data:{workspaceId:input.workspaceId,actorId:person.id,actorName:person.name,action:input.action,subjectType:input.subjectType,subjectId:input.subjectId,version:input.version,outcome:input.outcome,requestKey:input.requestKey,createdAt:input.at}});
}
