import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { getVerifiedWorkspaceActor, listAccessibleWorkspaces, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorUuid } from "@/lib/listings/policy";
import { appendGovernanceAudit, governanceContext } from "./audit";
import { getGovernanceAccess, getGovernanceOwner, governanceAvailable } from "./access";
import { activityDetail, activityHistory } from "./history";
import type { ActivityFilters, ActivityList } from "./policy";
import { createGovernanceRetention } from "./retention";

function text(value:unknown,field:string,max=2000) {if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))throw new WorkspaceAccessError(400,`Provide a valid ${field}.`);return value.trim().normalize("NFC");}
function fields(value:unknown,allowed:string[]){try{return listingEditorFields(value,allowed);}catch{throw new WorkspaceAccessError(400,"Provide only the supported activity fields.");}}
function uuid(value:unknown,field:string){try{return listingEditorUuid(value,field);}catch{throw new WorkspaceAccessError(400,`Provide a valid ${field}.`);}}
function filters(value:Record<string,unknown>):ActivityFilters {
 const subjectType=value.subjectType??"",outcome=value.outcome??"",page=value.page===undefined||value.page===""?1:Number(value.page);
 if(typeof subjectType!=="string"||subjectType.length>48||!/^[a-z_]*$/u.test(subjectType))throw new WorkspaceAccessError(400,"Choose one activity subject type.");
 if(typeof outcome!=="string"||!["","requested","confirmed","failed","unknown","held"].includes(outcome))throw new WorkspaceAccessError(400,"Choose one activity outcome.");
 if(!Number.isSafeInteger(page)||page<1||page>1_000_000||Array.isArray(value.page))throw new WorkspaceAccessError(400,"Choose a valid history page.");
 return {subjectType,outcome,page};
}
export function createGovernanceService(configuration:{database:PrismaClient;storage:ArtworkStorage;now?:()=>Date}) {
 const {database}=configuration;
 const now=()=>{const at=new Date((configuration.now?.()??new Date()).getTime());if(!Number.isFinite(at.getTime()))throw new WorkspaceAccessError(400,"Use a valid server clock.");return at;};
 async function scoped<T>(actor:WorkspaceActor,wid:string,work:(tx:Prisma.TransactionClient,at:Date)=>Promise<T>) {
  return database.$transaction(async tx=>{await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;await lockWorkspace(tx,wid);return work(tx,now());},{timeout:30_000});
 }
 async function list(tx:Prisma.TransactionClient,actor:WorkspaceActor,wid:string,query:ActivityFilters,at:Date):Promise<ActivityList> {
  const scope=await getGovernanceAccess(tx,actor,wid,at),history=await activityHistory(tx,wid,query);
  const people=scope.access.role==="owner"?await tx.user.findMany({where:{emailVerified:true,banned:false,workspaceMemberships:{some:{workspaceId:wid,role:"operator"}}},select:{id:true,name:true},orderBy:{name:"asc"}}):[];
  const grants=scope.access.role==="owner"?await tx.governanceGrant.findMany({where:{workspaceId:wid},include:{user:{select:{name:true}}},orderBy:[{createdAt:"desc"},{id:"desc"}]}):[];
  return {access:scope.access,filters:query,...history,pageSize:100,people,grants:grants.map(grant=>({id:grant.id,userId:grant.userId,userName:grant.user.name,expiresAt:grant.expiresAt,revokedAt:grant.revokedAt,active:!grant.revokedAt&&grant.expiresAt>at,grantedByName:grant.grantedByName}))};
 }
 return {
  ...createGovernanceRetention({...configuration,now}),
  async navigation(actor:WorkspaceActor) {
   const person=await getVerifiedWorkspaceActor(database,actor),workspaces=await listAccessibleWorkspaces(database,person),result:string[]=[];
   for(const workspace of workspaces){if(workspace.role==="owner"){result.push(workspace.id);continue;}if(workspace.role!=="operator")continue;
    const allowed=await database.$transaction(async tx=>{if(!await governanceAvailable(tx))return false;try{await getGovernanceAccess(tx,person,workspace.id,now());return true;}catch(error){if(error instanceof WorkspaceAccessError)return false;throw error;}});if(allowed)result.push(workspace.id);
   }return result;
  },
  list(actor:WorkspaceActor,wid:string,query:Record<string,unknown>={}){const parsed=filters(query);return scoped(actor,wid,(tx,at)=>list(tx,actor,wid,parsed,at));},
  detail(actor:WorkspaceActor,wid:string,eventKey:string){return scoped(actor,wid,async(tx,at)=>{const scope=await getGovernanceAccess(tx,actor,wid,at);if(typeof eventKey!=="string"||eventKey.length>300)throw new WorkspaceAccessError(404,"Activity event not found.");
   // Next 16 Page params preserve percent-encoded delimiters; Route Handlers
   // may already have decoded them. Both paths resolve one canonical key.
   let canonicalKey:string;try{canonicalKey=decodeURIComponent(eventKey);}catch{throw new WorkspaceAccessError(404,"Activity event not found.");}
   if(!/^[a-z_]+:[a-zA-Z0-9_-]+$/u.test(canonicalKey))throw new WorkspaceAccessError(404,"Activity event not found.");const event=await activityDetail(tx,wid,canonicalKey);if(!event)throw new WorkspaceAccessError(404,"Activity event not found.");return {access:scope.access,event};});},
  grant(actor:WorkspaceActor,wid:string,value:unknown){const input=fields(value,["userId","expiresAt","reason","confirmed","requestKey"]),userId=text(input.userId,"Operator",200),reason=text(input.reason,"grant reason"),requestKey=uuid(input.requestKey,"request key"),expiresAt=new Date(String(input.expiresAt));if(input.confirmed!==true||!Number.isFinite(expiresAt.getTime()))throw new WorkspaceAccessError(400,"Explicitly confirm the named Operator and expiry.");
   return scoped(actor,wid,async(tx,at)=>{const scope=await getGovernanceOwner(tx,actor,wid);if(expiresAt<=at||expiresAt.getTime()>at.getTime()+31*86_400_000)throw new WorkspaceAccessError(400,"Choose a future expiry within 31 days.");
    const previous=await tx.governanceGrant.findUnique({where:{workspaceId_requestKey:{workspaceId:wid,requestKey}}});if(previous){if(previous.userId!==userId||previous.expiresAt.getTime()!==expiresAt.getTime()||previous.reason!==reason)throw new WorkspaceAccessError(409,"This request key belongs to another grant.");return list(tx,actor,wid,filters({}),at);}
    if(!await tx.workspaceMembership.findFirst({where:{workspaceId:wid,userId,role:"operator",user:{emailVerified:true,banned:false}}}))throw new WorkspaceAccessError(400,"Choose a current verified Operator in this workspace.");
    await governanceContext(tx,wid,scope.actor.id,at);const grant=await tx.governanceGrant.create({data:{workspaceId:wid,userId,action:"activity_read",expiresAt,grantedById:scope.actor.id,grantedByName:scope.actor.name,reason,requestKey,createdAt:at}});
    await appendGovernanceAudit(tx,{workspaceId:wid,actor:scope.actor,action:"activity_grant_created",subjectType:"activity_grant",subjectId:grant.id,outcome:"confirmed",at,requestKey});return list(tx,actor,wid,filters({}),at);
   });
  },
  revoke(actor:WorkspaceActor,wid:string,value:unknown){const input=fields(value,["grantId","reason","requestKey"]),grantId=uuid(input.grantId,"grant"),requestKey=uuid(input.requestKey,"request key");text(input.reason,"revocation reason");return scoped(actor,wid,async(tx,at)=>{const scope=await getGovernanceOwner(tx,actor,wid),grant=await tx.governanceGrant.findFirst({where:{workspaceId:wid,id:grantId}});if(!grant)throw new WorkspaceAccessError(404,"Activity grant not found.");await governanceContext(tx,wid,scope.actor.id,at);if(!grant.revokedAt){await tx.governanceGrant.update({where:{id:grant.id},data:{revokedAt:at,revokedById:scope.actor.id}});await appendGovernanceAudit(tx,{workspaceId:wid,actor:scope.actor,action:"activity_grant_revoked",subjectType:"activity_grant",subjectId:grant.id,outcome:"confirmed",at,requestKey});}return list(tx,actor,wid,filters({}),at);});},
 };
}
export type GovernanceService=ReturnType<typeof createGovernanceService>;
