import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { GuideContent, GuideSummary, GuideWorkContext } from "@/lib/brand-guides/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

const summaryInclude = {review:true} as const;
async function guidesAvailable(tx:Prisma.TransactionClient){const rows=await tx.$queryRaw<{available:boolean}[]>`SELECT to_regclass('public.workspace_brand_guides') IS NOT NULL AS available`;return rows[0]?.available===true;}
type SummaryRow = Prisma.BrandGuideVersionGetPayload<{include:typeof summaryInclude}>;
export function brandGuideSummary(row:SummaryRow|null,workspaceId:string):GuideSummary|null {
  if(!row||row.review?.status!=="published"||!row.review.decidedAt)return null;
  const content=row.content as unknown as GuideContent;
  return {id:row.id,number:row.number,title:row.title,datedOn:row.datedOn.toISOString().slice(0,10),palette:content.palette,voice:content.voice,writingSample:content.writingSample,permittedUses:content.permittedUses,fingerprint:row.fingerprint,href:`/workspaces/${encodeURIComponent(workspaceId)}/brand-range/guide/${row.id}`,publishedAt:row.review.decidedAt.toISOString(),reviewerName:row.review.decidedByName??row.review.reviewerName};
}
export async function readBrandGuideContextInTransaction(transaction:Prisma.TransactionClient,workspaceId:string,input:{subjectKind?:string;subjectId?:string;subjectVersion?:string}={}):Promise<GuideWorkContext>{
  if(!await guidesAvailable(transaction))return {current:null,adopted:null,recorded:null,label:"Version not recorded"};
  const current=await transaction.workspaceBrandGuide.findUnique({where:{workspaceId},include:{currentVersion:{include:summaryInclude}}});
  const binding=input.subjectKind&&input.subjectId?await transaction.brandGuideWorkBinding.findUnique({where:{workspaceId_subjectKind_subjectId:{workspaceId,subjectKind:input.subjectKind,subjectId:input.subjectId}},include:{guideVersion:{include:summaryInclude}}}):null;
  const recorded=input.subjectKind&&input.subjectId&&input.subjectVersion?await transaction.brandGuideUse.findUnique({where:{workspaceId_subjectKind_subjectId_subjectVersion:{workspaceId,subjectKind:input.subjectKind,subjectId:input.subjectId,subjectVersion:input.subjectVersion}},include:{guideVersion:{include:summaryInclude}}}):null;
  return {current:brandGuideSummary(current?.currentVersion??null,workspaceId),adopted:brandGuideSummary(binding?.guideVersion??null,workspaceId),recorded:brandGuideSummary(recorded?.guideVersion??null,workspaceId),label:recorded?`Version ${recorded.guideVersion.number}`:"Version not recorded"};
}
export async function assertGuideWorkSubject(transaction:Prisma.TransactionClient,workspaceId:string,subjectKind:string,subjectId:string){
  const target=subjectKind==="campaign"?await transaction.marketingCampaign.findFirst({where:{id:subjectId,workspaceId},select:{id:true}}):subjectKind==="listing"?await transaction.listing.findFirst({where:{id:subjectId,workspaceId},select:{id:true}}):subjectKind==="artwork"?await transaction.artwork.findFirst({where:{id:subjectId,workspaceId},select:{id:true}}):subjectKind==="shop"?await transaction.shop.findFirst({where:{id:subjectId,workspaceId},select:{id:true}}):null;
  if(!target)throw new WorkspaceAccessError(404,"The selected work record is not available in this workspace.");
}
export async function captureBrandGuideUseInTransaction(transaction:Prisma.TransactionClient,input:{workspaceId:string;actorId:string;actorName:string;subjectKind:string;subjectId:string;subjectVersion:string;at:Date}):Promise<GuideSummary|null>{
  if(!await guidesAvailable(transaction))return null;
  await assertGuideWorkSubject(transaction,input.workspaceId,input.subjectKind,input.subjectId);
  const prior=await transaction.brandGuideUse.findUnique({where:{workspaceId_subjectKind_subjectId_subjectVersion:{workspaceId:input.workspaceId,subjectKind:input.subjectKind,subjectId:input.subjectId,subjectVersion:input.subjectVersion}},include:{guideVersion:{include:summaryInclude}}});
  if(prior)return brandGuideSummary(prior.guideVersion,input.workspaceId);
  const binding=await transaction.brandGuideWorkBinding.findUnique({where:{workspaceId_subjectKind_subjectId:{workspaceId:input.workspaceId,subjectKind:input.subjectKind,subjectId:input.subjectId}},include:{guideVersion:{include:summaryInclude}}});
  if(!binding)return null; // Never invent an historical version or adopt silently.
  const summary=brandGuideSummary(binding.guideVersion,input.workspaceId);
  if(!summary)throw new WorkspaceAccessError(409,"The explicitly selected brand guide is not a published guide.");
  await transaction.brandGuideUse.create({data:{workspaceId:input.workspaceId,subjectKind:input.subjectKind,subjectId:input.subjectId,subjectVersion:input.subjectVersion,guideVersionId:binding.guideVersionId,actorId:input.actorId,actorName:input.actorName,approvedAt:input.at}});
  return summary;
}
