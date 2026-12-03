import "server-only";
import type { WorkspaceAccess, WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorId, listingEditorUuid } from "@/lib/listings/policy";
import type { EtsyReceiptContext, EtsyReceiptMoney, EtsyReceiptSession, EtsyReceiptVariation } from "@/lib/etsy/receipt-provider";

export const RECEIPT_RECONCILE_INTERVAL_MS=15*60*1000;
export const RECEIPT_OVERLAP_SECONDS=7*24*60*60;
export const RECEIPT_INITIAL_TIMESTAMP=946684800;
export type EtsyReceiptJobStatus="queued"|"running"|"completed"|"failed"|"needs_attention";
export type EtsyOrderMoney=EtsyReceiptMoney&{decimal:string};
export type EtsyOrderSummary={id:string;reference:string;shopId:string;shopName:string;receiptId:string|null;externalShopId:string|null;status:string;etsyStatus:string|null;purchaseAt:Date|null;updatedAt:Date;currency:string|null;total:EtsyOrderMoney|null;lineCount:number;unmatchedCount:number;legacy:boolean};
export type EtsyOrderLineRecord={id:string;transactionId:string;listingId:string|null;externalListingId:string|null;externalVariationId:string|null;sku:string|null;title:string;quantity:number;originalQuantity:number;purchaseAt:Date;paidAt:Date|null;price:EtsyOrderMoney;shippingCost:EtsyOrderMoney|null;isDigital:boolean;variations:EtsyReceiptVariation[];mappingStatus:string;mappingReason:string|null;productId:string|null;variantId:string|null;artworkId:string|null;artworkVersionId:string|null;mappingSnapshot:Record<string,unknown>|null;history:{id:string;createdAt:Date;data:Record<string,unknown>}[]};
export type EtsyOrderDetail={access:WorkspaceAccess;order:EtsyOrderSummary;receipt:{id:string;receiptId:string;externalShopId:string;sellerUserId:string;sourceUpdatedAt:Date;isPaid:boolean;isShipped:boolean;countryIso:string|null;totals:Record<string,EtsyOrderMoney|null>;refunds:{amount:EtsyOrderMoney;createdTimestamp:number|null;status:string|null}[]}|null;lines:EtsyOrderLineRecord[];history:{id:string;createdAt:Date;actorName:string;source:string;data:Record<string,unknown>}[]};
export type EtsyReceiptJobRecord={id:string;shopId:string;shopName:string;mode:"window"|"receipt";source:string;receiptId:string|null;status:EtsyReceiptJobStatus;phase:string;windowStart:number;windowEnd:number;nextOffset:number;pageCount:number;expectedCount:number|null;processedCount:number;skippedUnpaidCount:number;restartCount:number;attemptCount:number;lastError:string|null;errorKind:string|null;nextAttemptAt:Date;createdAt:Date;updatedAt:Date;completedAt:Date|null;requesterName:string;canRetry:boolean};
export type EtsyReceiptJobDetail={access:WorkspaceAccess;job:EtsyReceiptJobRecord};
export type EtsyOrderShop={id:string;name:string;externalShopId:string|null;connectionStatus:string;canReconcile:boolean;issue:string|null;lastError:string|null;errorKind:string|null;lastSuccessfulReconciliation:Date|null;coveredThrough:Date|null;nextCheckAt:Date|null;activeJobId:string|null};
export type EtsyOrderList={access:WorkspaceAccess;shops:EtsyOrderShop[];orders:EtsyOrderSummary[];total:number;page:number;pageSize:number;shopId:string|null;jobs:EtsyReceiptJobRecord[]};
export type EtsyReceiptWithSession=<T>(actor:WorkspaceActor,workspaceId:string,shopId:string,expected:EtsyReceiptContext,work:(session:EtsyReceiptSession)=>Promise<T>,guard:()=>Promise<void>)=>Promise<T>;
export type EtsyReceiptConnectionCheck=(actor:WorkspaceActor,workspaceId:string,shopId:string)=>Promise<EtsyReceiptContext>;
export class EtsyReceiptValidationError extends WorkspaceAccessError{constructor(readonly field:string,message:string,status=400){super(status,message);this.name="EtsyReceiptValidationError";}}
export const receiptHash=listingEditorHash;
export function receiptFields(value:unknown,allowed:readonly string[]){try{return listingEditorFields(value,allowed);}catch{throw new EtsyReceiptValidationError("form","Provide only supported order reconciliation fields.");}}
export function receiptUuid(value:unknown,field:string){try{return listingEditorUuid(value,field);}catch{throw new EtsyReceiptValidationError(field,`Choose a valid ${field}.`);}}
export function receiptId(value:unknown,field:string){try{return listingEditorId(value,field);}catch{throw new EtsyReceiptValidationError(field,`Choose a valid ${field}.`);}}
export function externalReceiptId(value:unknown){if(typeof value!=="string"||!/^[1-9]\d{0,18}$/u.test(value)||BigInt(value)>9_223_372_036_854_775_807n)throw new EtsyReceiptValidationError("receiptId","Use the original positive Etsy receipt identifier.");return value;}
export function moneyRecord(value:EtsyReceiptMoney|null):EtsyOrderMoney|null{if(!value)return null;let amount=BigInt(value.amount);const divisor=BigInt(value.divisor),negative=amount<0n;if(negative)amount=-amount;const integer=amount/divisor;let remainder=amount%divisor,decimals="";for(let i=0;i<12&&remainder;i++){remainder*=10n;decimals+=(remainder/divisor).toString();remainder%=divisor;}const decimal=remainder?`${value.amount}/${value.divisor}`:`${negative?"-":""}${integer}${decimals?"."+decimals:""}`;return {...value,decimal};}
