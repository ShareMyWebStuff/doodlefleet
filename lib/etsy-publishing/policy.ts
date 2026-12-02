import "server-only";
import type { WorkspaceAccess, WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import type { ListingPublicationReview, ListingPublicationSnapshot } from "@/lib/listing-publication/policy";
import { publicationFields, publicationHash, publicationText, publicationUuid } from "@/lib/listing-publication/policy";
import type { EtsyDraftListingInput, EtsyInventoryInput, EtsyListingEvidence, EtsyPropertyInput, EtsyPublishContext, EtsyPublishSession, EtsyReconciliationEvidence } from "@/lib/etsy/publish-provider";

export type EtsyPublishingStatus="queued"|"running"|"failed"|"needs_attention"|"published";
export const ETSY_PUBLISH_TRANSLATOR_VERSION="etsy-physical-print-2026-12-02.1";
export type EtsyPublishingPhase="queued"|"preparing"|"creating"|"draft_saved"|"configuring"|"media"|"activating"|"verifying"|"completed"|"reconciling";
export type EtsyPublishingBlocker={field:string;message:string;href:string};
export type EtsyPublishingImage={id:string;itemId:string;position:number;checksum:string;altText:string;status:string;externalImageId:string|null;verifiedAt:Date|null};
export type EtsyPublishingEvent={id:string;event:string;actorName:string;createdAt:Date;details:Record<string,unknown>};
export type EtsyPublishingJob={id:string;workspaceId:string;listingId:string;shopId:string;shopName:string;title:string;signoffId:string;approvalRevision:number;fingerprint:string;status:EtsyPublishingStatus;phase:EtsyPublishingPhase;externalShopId:string;externalShopName:string;externalListingId:string|null;externalListingUrl:string|null;remoteState:string|null;lastError:string|null;errorKind:string|null;attemptCount:number;createdAt:Date;updatedAt:Date;verifiedAt:Date|null;images:EtsyPublishingImage[];events:EtsyPublishingEvent[];canRetry:boolean;reconciliation:EtsyReconciliationEvidence|null;uniqueExactCandidateId:string|null};
export type EtsyPublishingDetail={access:WorkspaceAccess;job:EtsyPublishingJob};
export type EtsyPublishingList={access:WorkspaceAccess;jobs:EtsyPublishingJob[]};
export type EtsyPublishingReview={access:WorkspaceAccess;review:ListingPublicationReview;writePlan:ReturnType<typeof publicationWritePlan>;connection:{status:string;externalShopId:string|null;externalShopName:string|null;lastSuccessfulCheck:Date|null};existingRemote:{listingId:string;state:string;url:string|null}|null;blockers:EtsyPublishingBlocker[];canPublish:boolean;job:EtsyPublishingJob|null};
export type EtsyPublishingWithSession=<T>(actor:WorkspaceActor,workspaceId:string,shopId:string,expected:EtsyPublishContext,work:(session:EtsyPublishSession)=>Promise<T>,beforeRequest:()=>Promise<void>)=>Promise<T>;
export type EtsyPublishingConnectionCheck=(actor:WorkspaceActor,workspaceId:string,shopId:string)=>Promise<EtsyPublishContext>;
export class EtsyPublishingValidationError extends WorkspaceAccessError {
  constructor(readonly field:string,message:string,status=400){super(status,message);this.name="EtsyPublishingValidationError";}
}
export const publishingHash=publicationHash;
export function publishingFields(value:unknown,allowed:readonly string[]){try{return publicationFields(value,allowed);}catch{throw new EtsyPublishingValidationError("form","Provide only supported publishing fields.");}}
export function publishingUuid(value:unknown,field:string){try{return publicationUuid(value,field);}catch{throw new EtsyPublishingValidationError(field,`Choose a valid ${field}.`);}}
export function publishingText(value:unknown,field:string,max=2000){try{return publicationText(value,field,max);}catch{throw new EtsyPublishingValidationError(field,`Provide valid ${field}.`);}}
export function publicationWritePlan(snapshot:ListingPublicationSnapshot):{draft:EtsyDraftListingInput;inventory:EtsyInventoryInput;properties:EtsyPropertyInput[];blockers:{field:string;message:string}[]} {
  const blockers:{field:string;message:string}[]=[], settings=snapshot.settings.content,variants=snapshot.variants;
  if(snapshot.destination.channel!=="etsy")blockers.push({field:"channel",message:"Only the reviewed Etsy destination can be published here."});
  if(snapshot.listing.product?.type!=="physical")blockers.push({field:"productId",message:"This release supports physical prints. A digital listing needs an approved delivery-file workflow before publication."});
  const currency=snapshot.destination.currency;
  if(!["GBP","EUR","USD","CAD","AUD"].includes(currency))blockers.push({field:"currency",message:"Choose one of the supported two-decimal shop currencies: GBP, EUR, USD, CAD or AUD."});
  for(const field of ["taxonomyId","shippingProfileId","readinessStateId"] as const)if(!/^[1-9]\d{0,18}$/u.test(settings[field]))blockers.push({field,message:`${field} must be the verified numeric Etsy identifier, rather than a label.`});
  if(settings.returnPolicyId&&!/^[1-9]\d{0,18}$/u.test(settings.returnPolicyId))blockers.push({field:"returnPolicyId",message:"Use the verified numeric Etsy return-policy identifier."});
  const properties:EtsyPropertyInput[]=[];
  if(settings.categoryAttributes.trim()) {
    try {
      const parsed:unknown=JSON.parse(settings.categoryAttributes);
      if(!Array.isArray(parsed)||parsed.length>100)throw new Error();
      for(const value of parsed){if(!value||typeof value!=="object"||Array.isArray(value))throw new Error();const row=value as Record<string,unknown>;if(Object.keys(row).some((key)=>!["propertyId","values","valueIds","scaleId"].includes(key))||typeof row.propertyId!=="string"||!/^[1-9]\d{0,18}$/u.test(row.propertyId)||!Array.isArray(row.values)||!row.values.length||row.values.some((entry)=>typeof entry!=="string"||!entry.trim()||entry.length>200)||(row.valueIds!==undefined&&(!Array.isArray(row.valueIds)||row.valueIds.some((entry)=>typeof entry!=="string"||!/^[1-9]\d{0,18}$/u.test(entry))))||(row.scaleId!==undefined&&row.scaleId!==null&&(typeof row.scaleId!=="string"||!/^[1-9]\d{0,18}$/u.test(row.scaleId))))throw new Error();properties.push({propertyId:row.propertyId,values:row.values as string[],...(row.valueIds?{valueIds:row.valueIds as string[]}:{}),...(row.scaleId!==undefined?{scaleId:row.scaleId as string|null}:{})});}
      if(new Set(properties.map((row)=>row.propertyId)).size!==properties.length)throw new Error();
    }catch{blockers.push({field:"categoryAttributes",message:"Category notes are review evidence. To publish required attributes, provide a reviewed JSON array of Etsy propertyId, values and applicable valueIds/scaleId; prose is never sent as provider data."});}
  }
  if(!variants.length||variants.length>200)blockers.push({field:"variants",message:"Choose between one and 200 exact approved variants."});
  if(variants.some((variant)=>!variant.valid||variant.netPriceMinor===null||variant.netPriceMinor<0||variant.currency!==currency||variant.status==="archived"))blockers.push({field:"variants",message:"Every offered variant needs its exact valid approved price in the destination currency and an active catalogue SKU."});
  // Etsy's two documented custom variation properties represent exact catalogue
  // dimensions. Frame and finish are combined, rather than invented as a third axis.
  const sizes=[...new Set(variants.map((variant)=>variant.size??""))], finishes=[...new Set(variants.map((variant)=>[variant.frame,variant.finish].filter(Boolean).join(" / ")))];
  const hasSize=sizes.some((value)=>value.trim()),hasFinish=finishes.some((value)=>value.trim());
  const axes=[...(sizes.length>1?["513"]:[]),...(finishes.length>1?["514"]:[])];
  if(variants.length>1&&!axes.length)blockers.push({field:"variants",message:"The offered SKUs need distinct size or frame/finish combinations to identify each Etsy inventory product."});
  if(new Set(variants.map((variant)=>`${variant.size??""}\u0000${[variant.frame,variant.finish].filter(Boolean).join(" / ")}`)).size!==variants.length)blockers.push({field:"variants",message:"Several SKUs share the same size and frame/finish combination; resolve that ambiguity before publishing."});
  const quantity=settings.quantity??0;
  if(quantity<variants.length)blockers.push({field:"quantity",message:"The approved total quantity must provide at least one unit for each offered SKU. Increase the reviewed quantity or reduce the selected variants."});
  const draft:EtsyDraftListingInput={title:snapshot.listing.title,description:snapshot.listing.description,tags:snapshot.listing.tags,quantity,priceMinor:variants[0]?.netPriceMinor??0,currency,taxonomyId:settings.taxonomyId,whoMade:settings.whoMade as EtsyDraftListingInput["whoMade"],whenMade:settings.whenMade,isSupply:settings.isSupply===true,type:"physical",shippingProfileId:settings.shippingProfileId,readinessStateId:settings.readinessStateId,returnPolicyId:settings.returnPolicyId||null};
  const inventory:EtsyInventoryInput={currency,products:variants.map((variant,index)=>({sku:variant.sku,properties:[...(hasSize?[{propertyId:"513",propertyName:"Size",values:[variant.size??"Unspecified"]}]:[]),...(hasFinish?[{propertyId:"514",propertyName:"Frame / finish",values:[[variant.frame,variant.finish].filter(Boolean).join(" / ")||"Unframed"]}]:[])],offerings:[{quantity:Math.floor(quantity/variants.length)+(index<quantity%variants.length?1:0),priceMinor:variant.netPriceMinor??0,enabled:true,readinessStateId:settings.readinessStateId}]})),priceOnProperty:axes,quantityOnProperty:axes,skuOnProperty:axes,readinessStateOnProperty:[]};
  return {draft,inventory,properties,blockers};
}
export function listingEvidenceMatches(actual:EtsyListingEvidence,expected:EtsyDraftListingInput,shopId:string):boolean {
  return actual.type==="physical"&&actual.shopId===shopId&&actual.title===expected.title&&actual.description===expected.description&&publishingHash([...actual.tags].sort())===publishingHash([...expected.tags].sort())&&actual.currency===expected.currency&&actual.taxonomyId===expected.taxonomyId&&actual.whoMade===expected.whoMade&&actual.whenMade===expected.whenMade&&actual.isSupply===expected.isSupply&&actual.shippingProfileId===expected.shippingProfileId&&actual.returnPolicyId===expected.returnPolicyId;
}
