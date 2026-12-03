import "server-only";
import type { WorkspaceAccess, WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { supplierOrderFields, supplierOrderHash, supplierOrderText, supplierOrderUuid } from "@/lib/supplier-orders/policy";
import type { SupplierOrderGrants } from "@/lib/supplier-orders/policy";
import type { PrintShrimpOrderSession } from "@/lib/supplier-orders/provider";
import type { EtsyReceiptContext } from "@/lib/etsy/receipt-provider";
import type { EtsyShipmentSession, EtsyShipmentReadSession } from "@/lib/etsy/shipment-provider";
export const TRACKING_POLL_INTERVAL_MS=30*60_000,TRACKING_CONFIRMATION_TTL_MS=60*60_000;
export const trackingFields=supplierOrderFields,trackingHash=supplierOrderHash,trackingText=supplierOrderText,trackingUuid=supplierOrderUuid;
export class SupplierTrackingError extends WorkspaceAccessError {constructor(readonly field:string,message:string,status=400){super(status,message);this.name="SupplierTrackingError";}}
export type ParcelScope={lineId:string;quantity:number}[];
export type SupplierDispatchGrants=SupplierOrderGrants;
export type SupplierTrackingBlocker={code:string;message:string;href:string};
export type SupplierTrackingDetail={
 access:WorkspaceAccess;orderId:string;shopId:string;shopName:string;receiptId:string;supplierOrderId:string;externalReference:string;buyerPaymentStatus:string;etsyStatus:string;cancelled:boolean;
 tracking:{stage:string;supplierStatus:string|null;carrier:string|null;tracking:string|null;lastConfirmedAt:Date|null;lastCheckedAt:Date|null;lastError:string|null;errorKind:string|null;pollStatus:string;nextPollAt:Date|null};
 lines:{lineId:string;transactionId:string;sku:string|null;title:string;quantity:number;dispatchedQuantity:number;deliveredQuantity:number}[];
 parcels:{id:string;reference:string;revision:number;stage:string;carrier:string;tracking:string;scope:ParcelScope;source:string;checkedAt:Date;evidence:string;dispatchedAt:Date|null;deliveredAt:Date|null;deliveryEvidence:string|null;actorName:string;eligible:boolean;blockers:SupplierTrackingBlocker[];fingerprint:string;etsy:{status:string;intentId:string|null;sendStartedAt:Date|null;shipmentId:string|null;lastConfirmedAt:Date|null;lastCheckedAt:Date|null;lastError:string|null;nextAction:string}}[];
 allPhysicalDispatched:boolean;allPhysicalDelivered:boolean;canDispatch:boolean;canManageGrants:boolean;history:{id:string;event:string;parcelId:string|null;actorName:string;createdAt:Date;data:Record<string,unknown>}[];
};
export type TrackingSupplierSession=<T>(actor:WorkspaceActor,wid:string,shopId:string,expected:{connectionId:string;generation:number},work:(session:PrintShrimpOrderSession)=>Promise<T>,guard?:()=>Promise<void>)=>Promise<T>;
export type TrackingEtsySession=<T>(actor:WorkspaceActor,wid:string,shopId:string,expected:EtsyReceiptContext,work:(session:EtsyShipmentSession)=>Promise<T>,guard?:()=>Promise<void>)=>Promise<T>;
export type TrackingEtsyReadSession=<T>(actor:WorkspaceActor,wid:string,shopId:string,expected:EtsyReceiptContext,work:(session:EtsyShipmentReadSession)=>Promise<T>,guard?:()=>Promise<void>)=>Promise<T>;
export function trackingTime(value:unknown,field:string,at:Date){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)||!Number.isFinite(Date.parse(value)))throw new SupplierTrackingError(field,"Use a valid date and time with a UTC offset.");const date=new Date(value);if(date>at||date.getUTCFullYear()<2000)throw new SupplierTrackingError(field,"Record when the external check actually happened, not a future time.");return date;}
