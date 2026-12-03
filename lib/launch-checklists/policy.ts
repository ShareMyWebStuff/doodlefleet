import "server-only";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorId, listingEditorText, listingEditorUuid } from "@/lib/listings/policy";

export type LaunchCheck="correct"|"wrong"|"not_checked";
export type LaunchSeverity="critical"|"major"|"minor";
export type LaunchDefectStatus="open"|"in_progress"|"resolved";
export type LaunchPilotEntry={listingId:string;title:string;publicationJobId:string;publicationRevision:number;publicationFingerprint:string;externalShopId:string;externalListingId:string;verifiedAt:string;heroChecksum:string|null;basisFingerprint:string};
export type LaunchEvidence={id:string;kind:"inspection"|"spend"|"order"|"tracking"|"recovery";listingId:string|null;actorId:string;actorName:string;createdAt:Date;approvalId:string|null;data:Record<string,unknown>};
export type LaunchDefectEvent={id:string;event:string;actorName:string;createdAt:Date;data:Record<string,unknown>};
export type LaunchDefect={id:string;pilotId:string;listingId:string|null;title:string;severity:LaunchSeverity;status:LaunchDefectStatus;assigneeId:string;assigneeName:string;assigneeEligible:boolean;nextAction:string;resolution:string|null;version:number;cycle:number;cycleStartedAt:Date;taskId:string|null;createdAt:Date;updatedAt:Date;events:LaunchDefectEvent[];recovery:LaunchEvidence[]};
export type LaunchBlocker={code:string;message:string;href:string;listingId:string|null;defectId:string|null};
export type LaunchReadiness={fingerprint:string;ready:boolean;canSignoff:boolean;canExpand:boolean;blockers:LaunchBlocker[]};
export type LaunchSignoff={id:string;fingerprint:string;actorId:string;actorName:string;createdAt:Date;note:string;approvalId:string;isCurrent:boolean;snapshot:Record<string,unknown>};
export type LaunchPilotRecord={id:string;shopId:string;shopName:string;number:number;version:number;actorName:string;createdAt:Date;entries:LaunchPilotEntry[];isLatest:boolean};
export type LaunchChecklistDetail={access:WorkspaceAccess;pilot:LaunchPilotRecord;liveBasis:{listingId:string;fingerprint:string;knownState:string;valid:boolean;reason:string|null;values:Record<string,unknown>}[];evidence:LaunchEvidence[];defects:LaunchDefect[];signoffs:LaunchSignoff[];readiness:LaunchReadiness;assignees:{id:string;name:string}[];pilotJourneys?:{runId:string|null;fingerprint:string}};
export type LaunchChecklistList={access:WorkspaceAccess;shops:{id:string;name:string}[];candidates:{shopId:string;shopName:string;listingId:string;title:string;publicationJobId:string;publicationRevision:number;externalShopId:string;externalListingId:string;verifiedAt:Date}[];pilots:LaunchPilotRecord[]};
export type LaunchExpansionEligibility={access:WorkspaceAccess;pilotId:string;shopId:string;eligible:boolean;fingerprint:string;signoffId:string|null;blockers:LaunchBlocker[]};
export class LaunchChecklistValidationError extends WorkspaceAccessError{constructor(readonly field:string,message:string,status=400){super(status,message);this.name="LaunchChecklistValidationError";}}
export const launchHash=listingEditorHash;
export function launchFields(value:unknown,allowed:readonly string[]){try{return listingEditorFields(value,allowed);}catch{throw new LaunchChecklistValidationError("form","Provide only supported launch checklist fields.");}}
export function launchUuid(value:unknown,field:string){try{return listingEditorUuid(value,field);}catch{throw new LaunchChecklistValidationError(field,`Choose a valid ${field}.`);}}
export function launchId(value:unknown,field:string){try{return listingEditorId(value,field);}catch{throw new LaunchChecklistValidationError(field,`Choose a valid ${field}.`);}}
export function launchText(value:unknown,field:string,max=2000,allowBlank=false){try{return listingEditorText(value,field,max,allowBlank);}catch{throw new LaunchChecklistValidationError(field,`Provide ${allowBlank?"valid":"non-empty"} ${field} of at most ${max} characters.`);}}
export function launchMoney(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>1_000_000_000)throw new LaunchChecklistValidationError("amountMinor","Record an explicit non-negative amount in minor units; zero is different from an unagreed amount.");return value as number;}
export function launchCurrency(value:unknown){if(!["GBP","EUR","USD","CAD","AUD"].includes(String(value)))throw new LaunchChecklistValidationError("currency","Choose GBP, EUR, USD, CAD or AUD explicitly.");return value as string;}
export function launchReference(value:unknown,field="reference"){const text=launchText(value,field,1000);if(/^(?:tbd|todo|pending|placeholder|n\/?a|none|unknown|test|demo|sample|0+)$/iu.test(text))throw new LaunchChecklistValidationError(field,"Use a real, non-sensitive evidence reference rather than a placeholder.");return text;}
export function launchDate(value:unknown,field:string){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/u.test(value)||!Number.isFinite(Date.parse(value+"T00:00:00Z"))||new Date(value+"T00:00:00Z").toISOString().slice(0,10)!==value)throw new LaunchChecklistValidationError(field,"Use a valid calendar date.");return value;}
export function launchListingUrl(value:unknown,externalListingId:string){try{const url=new URL(String(value));if(url.protocol!=="https:"||!["www.etsy.com","etsy.com"].includes(url.hostname)||url.username||url.password||!new RegExp(`^/listing/${externalListingId}(?:/|$)`,"u").test(url.pathname))throw new Error();return url.origin+url.pathname;}catch{throw new LaunchChecklistValidationError("url","Open and record the exact HTTPS Etsy listing URL for this pilot item.");}}
