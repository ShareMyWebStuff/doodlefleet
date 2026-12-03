import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { ActivityEvent, ActivityFilters } from "./policy";

/** These projections deliberately never select payloads, buyer wording, notes,
 * addresses, filenames, external references, URLs or credential columns. */
function sources(wid:string,invoiceEvents:boolean) {
  return Prisma.sql`
  SELECT 'governance'::text source,id::text,workspace_id,actor_id,actor_name,subject_type,subject_id,version,action,outcome,created_at FROM governance_audits WHERE workspace_id=${wid}
  UNION ALL SELECT 'access',e.id,e.workspace_id,e.actor_id,COALESCE(u.name,'Former workspace actor'),'workspace_access',COALESCE(e.invitation_id,e.target_user_id,e.workspace_id),NULL,e.event,NULL,e.created_at FROM workspace_access_audits e LEFT JOIN "user" u ON u.id=e.actor_id WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'task',e.id,t.workspace_id,e.actor_id,e.actor_name,'task',e.task_id,COALESCE(e.details->>'version',e.details->>'revision'),e.event,NULL,e.created_at FROM workspace_task_events e JOIN workspace_tasks t ON t.id=e.task_id WHERE t.workspace_id=${wid}
  UNION ALL SELECT 'brief',e.id,b.workspace_id,e.actor_id,e.actor_name,'brief',e.brief_id,e.version::text,e.event,NULL,e.created_at FROM brief_events e JOIN brand_briefs b ON b.id=e.brief_id WHERE b.workspace_id=${wid}
  UNION ALL SELECT 'service_plan',e.id,g.workspace_id,e.actor_id,e.actor_name,'service_plan',e.engagement_id,e.version::text,e.event,NULL,e.created_at FROM service_plan_events e JOIN service_engagements g ON g.id=e.engagement_id WHERE g.workspace_id=${wid}
  UNION ALL SELECT 'shop_checklist',e.id,i.workspace_id,e.actor_id,e.actor_name,'shop_checklist',e.item_id,e.version::text,e.event,NULL,e.created_at FROM shop_checklist_events e JOIN shop_checklist_items i ON i.id=e.item_id WHERE i.workspace_id=${wid}
  UNION ALL SELECT 'shop_setup',id,workspace_id,actor_id,actor_name,'shop_setup',shop_id,COALESCE(details->>'revision',details->>'settingsRevision'),event,NULL,created_at FROM shop_setup_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'product',id::text,workspace_id,actor_id,actor_name,'product',COALESCE(variant_id::text,product_id::text),COALESCE(details->>'revision',details->>'version'),event,NULL,created_at FROM product_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'supplier',id::text,workspace_id,actor_id,actor_name,'supplier_option',option_id::text,COALESCE(details->>'revisionId',details->>'revision',sample_id::text,mapping_id::text),event,NULL,created_at FROM supplier_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'cancellation',id::text,workspace_id,actor_id,actor_name,'cancellation',cancellation_id::text,COALESCE(data->>'revisionId',data->>'snapshotHash'),event,NULL,created_at FROM order_cancellation_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'launch_defect',id::text,workspace_id,actor_id,actor_name,'launch_defect',defect_id::text,COALESCE(data->>'revision',data->>'snapshotHash'),event,NULL,created_at FROM launch_defect_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'fulfilment_grant',id::text||'_created',workspace_id,granted_by_id,granted_by_name,'fulfilment_grant',id::text,id::text,'grant_created','confirmed',created_at FROM supplier_fulfilment_grants WHERE workspace_id=${wid}
  UNION ALL SELECT 'fulfilment_grant',id::text||'_revoked',workspace_id,revoked_by_id,COALESCE(revoked_by_name,'Workspace owner'),'fulfilment_grant',id::text,id::text,'grant_revoked','confirmed',revoked_at FROM supplier_fulfilment_grants WHERE workspace_id=${wid} AND revoked_at IS NOT NULL
  UNION ALL SELECT 'dispatch_grant',id::text||'_created',workspace_id,granted_by_id,granted_by_name,'dispatch_grant',id::text,id::text,'grant_created','confirmed',created_at FROM shop_dispatch_grants WHERE workspace_id=${wid}
  UNION ALL SELECT 'dispatch_grant',id::text||'_revoked',workspace_id,revoked_by_id,COALESCE(revoked_by_name,'Workspace owner'),'dispatch_grant',id::text,id::text,'grant_revoked','confirmed',revoked_at FROM shop_dispatch_grants WHERE workspace_id=${wid} AND revoked_at IS NOT NULL
  UNION ALL SELECT 'case_grant',id::text||'_created',workspace_id,granted_by_id,granted_by_name,'case_grant',id::text,id::text,'grant_created','confirmed',created_at FROM customer_case_grants WHERE workspace_id=${wid}
  UNION ALL SELECT 'case_grant',id::text||'_revoked',workspace_id,revoked_by_id,COALESCE(revoked_by_name,'Workspace owner'),'case_grant',id::text,id::text,'grant_revoked','confirmed',revoked_at FROM customer_case_grants WHERE workspace_id=${wid} AND revoked_at IS NOT NULL
  UNION ALL SELECT 'approval',e.id,r.workspace_id,e.actor_id,e.actor_name,r.subject_kind,COALESCE(r.listing_id,r.id),COALESCE(r.personalisation_revision_id::text,r.pricing_revision_id::text,r.supplier_inspection_id::text,r.title_version::text),e.event,NULL,e.created_at FROM approval_events e JOIN approval_requests r ON r.id=e.approval_request_id WHERE r.workspace_id=${wid}
  UNION ALL SELECT 'etsy_connection',id,workspace_id,actor_id,actor_name,'shop_connection',shop_id,COALESCE(details->>'generation',details->>'connectionGeneration'),event,NULL,created_at FROM etsy_connection_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'supplier_connection',id::text,workspace_id,actor_id,actor_name,'supplier_connection',COALESCE(connection_id::text,shop_id,workspace_id),COALESCE(details->>'generation',details->>'connectionGeneration'),event,NULL,created_at FROM supplier_connection_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'artwork',id::text,workspace_id,uploader_id,uploader_name,'artwork',artwork_id,id::text,'master_retained','confirmed',created_at FROM artwork_versions WHERE workspace_id=${wid}
  UNION ALL SELECT 'artwork_rights',id::text,workspace_id,actor_id,actor_name,'artwork_rights',version_id::text,revision::text,'rights_recorded','confirmed',created_at FROM artwork_rights_revisions WHERE workspace_id=${wid}
  UNION ALL SELECT 'publishing',e.id::text,e.workspace_id,j.requester_id,j.requester_name,'listing_publication',j.listing_id,j.signoff_id::text,e.event,NULL,e.created_at FROM etsy_publish_events e JOIN etsy_publish_jobs j ON j.id=e.job_id WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'sync',e.id::text,e.workspace_id,j.requester_id,j.requester_name,'listing_sync',j.id::text,COALESCE(e.details->>'revision',e.details->>'fingerprint',j.decision_hash),e.event,CASE WHEN e.event='field_needs_attention' THEN CASE WHEN e.details->>'writeOutcomeUncertain'='true' OR e.details->>'kind'='outcome_unknown' THEN 'unknown' ELSE 'failed' END WHEN e.event='sync_pass_finished' THEN CASE WHEN e.details->>'status' IN('completed','confirmed') THEN 'confirmed' WHEN e.details->>'status' IN('needs_reconciliation','uncertain') THEN 'unknown' ELSE 'held' END ELSE NULL END,e.created_at FROM etsy_sync_events e JOIN etsy_sync_jobs j ON j.id=e.job_id WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'supplier_submission',e.id::text,e.workspace_id,i.requester_id,i.requester_name,'supplier_submission',i.id::text,CASE WHEN p.created_at<=e.created_at THEN p.snapshot_hash ELSE i.snapshot_hash END,e.event,CASE WHEN e.event='supplier_confirmed' AND e.data->>'contentsVerified'='false' THEN 'held' ELSE NULL END,e.created_at FROM supplier_submission_events e JOIN supplier_submission_intents i ON i.id=e.intent_id LEFT JOIN supplier_submission_payloads p ON p.intent_id=i.id AND p.workspace_id=i.workspace_id WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'buyer_proof',e.id::text,e.workspace_id,CASE WHEN e.event IN('approved','changes_requested') AND d.id IS NOT NULL THEN 'proof-link:'||d.link_id::text ELSE COALESCE(v.requester_id,e.actor_id) END,CASE WHEN e.event IN('approved','changes_requested') AND d.id IS NOT NULL THEN 'Buyer via proof link' ELSE COALESCE(v.requester_name,e.actor_name) END,'buyer_proof',e.state_id::text,v.id::text,e.event,CASE WHEN e.event IN('approved','changes_requested') THEN 'confirmed' ELSE NULL END,e.created_at FROM buyer_proof_events e LEFT JOIN buyer_proof_versions v ON v.id::text=e.data->>'versionId' AND v.workspace_id=e.workspace_id LEFT JOIN buyer_proof_decisions d ON d.version_id=v.id AND d.decision=e.event WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'customer_case',id::text,workspace_id,actor_id,actor_name,'customer_case',case_id::text,COALESCE(data->>'revisionId',data->>'revision'),event,NULL,created_at FROM customer_case_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'refund',id::text,workspace_id,actor_id,actor_name,'refund',COALESCE(refund_id::text,order_id),COALESCE(data->>'revisionId',data->>'snapshotHash'),event,NULL,created_at FROM order_refund_events WHERE workspace_id=${wid}
  UNION ALL SELECT 'transaction',e.id::text,e.workspace_id,e.actor_id,e.actor_name,CASE WHEN e.entry_id IS NULL THEN CASE WHEN e.data->>'grantId' IS NOT NULL THEN 'finance_grant' ELSE 'shop_finance_access' END ELSE 'financial_entry' END,COALESCE(e.entry_id::text,e.data->>'grantId',e.shop_id),COALESCE(e.data->>'revision',t.fingerprint,e.data->>'grantId'),e.event,NULL,e.created_at FROM transaction_events e LEFT JOIN transaction_entries t ON t.id=e.entry_id WHERE e.workspace_id=${wid}
  UNION ALL SELECT 'supplier_tracking',e.id::text,e.workspace_id,COALESCE(d.requester_id,s.requester_id,e.actor_id),COALESCE(d.requester_name,s.requester_name,e.actor_name),'shipment',COALESCE(e.parcel_id::text,e.state_id::text),COALESCE(e.data->>'revision',e.data->>'scopeHash',d.fingerprint),e.event,CASE WHEN e.event='etsy_dispatch_held' AND e.data->>'reason'='outcome_unknown' THEN 'unknown' ELSE NULL END,e.created_at FROM supplier_tracking_observations e JOIN supplier_tracking_states s ON s.id=e.state_id LEFT JOIN etsy_dispatch_intents d ON d.id::text=e.data->>'dispatchIntentId' AND d.workspace_id=e.workspace_id WHERE e.workspace_id=${wid}
  ${invoiceEvents ? Prisma.sql`
  UNION ALL SELECT 'service_invoice',e.id::text,i.workspace_id,e.actor_id,e.actor_name,'service_invoice',i.id::text,e.version::text||':'||e.fingerprint,e.action,e.outcome,e.created_at FROM service_invoice_events e JOIN service_invoices i ON i.id=e.invoice_id AND i.engagement_id=e.engagement_id WHERE i.workspace_id=${wid}
  UNION ALL SELECT 'service_work',id::text,workspace_id,recorded_by_id,recorded_by_name,'service_work',id::text,fingerprint,'delivered_work_recorded','confirmed',created_at FROM service_delivered_work WHERE workspace_id=${wid}
  ` : Prisma.empty}
  `;
}
function projection(wid:string,invoiceEvents:boolean) {
 return Prisma.sql`SELECT source,id,workspace_id,actor_id,actor_name,subject_type,subject_id,version,action,COALESCE(outcome,CASE
 WHEN source='publishing' AND action='publication_confirmed' THEN 'requested'
 WHEN source='sync' AND action IN('decisions_confirmed','stock_write_authorized','material_write_authorized') THEN 'requested'
 WHEN source='buyer_proof' AND action IN('generated','render_retried','reminder_due') THEN 'requested'
 WHEN action IN('approved','changes_requested') THEN 'confirmed'
 WHEN action ~ '(unknown|uncertain|reconciliation|timeout)' THEN 'unknown'
 WHEN action ~ '(failed|failure|denied|refused|rejected|invalid|error)' THEN 'failed'
 WHEN action ~ '(held|blocked)' THEN 'held'
 WHEN action ~ '(requested|queued|started|claimed|prepared|attempted|authorized|sent)' THEN 'requested'
 ELSE 'confirmed' END) outcome,created_at FROM (${sources(wid,invoiceEvents)}) facts`;
}
type Row={source:string;id:string;workspace_id:string;actor_id:string;actor_name:string;subject_type:string;subject_id:string;version:string|null;action:string;outcome:ActivityEvent["outcome"];created_at:Date};
function dto(row:Row):ActivityEvent {
 const version=row.version&&/^[A-Za-z0-9:_-]{1,160}$/u.test(row.version)?row.version:null;
 return {key:`${row.source}:${row.id}`,id:row.id,source:row.source,workspaceId:row.workspace_id,actorId:row.actor_id,actorName:row.actor_name,subjectType:row.subject_type,subjectId:row.subject_id,version,action:row.action,outcome:row.outcome,createdAt:row.created_at,href:null};
}
async function invoiceHistoryAvailable(tx:Prisma.TransactionClient) { const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public.service_invoice_events') IS NOT NULL AS present`; return rows[0]?.present===true; }
export async function activityHistory(tx:Prisma.TransactionClient,wid:string,filters:ActivityFilters) {
 const invoiceEvents=await invoiceHistoryAvailable(tx);
 const where=Prisma.sql`WHERE (${filters.subjectType}='' OR subject_type=${filters.subjectType}) AND (${filters.outcome}='' OR outcome=${filters.outcome})`;
 const totals=await tx.$queryRaw<{count:bigint}[]>(Prisma.sql`SELECT count(*) count FROM (${projection(wid,invoiceEvents)}) activity ${where}`);
 const rows=await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${projection(wid,invoiceEvents)}) activity ${where} ORDER BY created_at DESC,source DESC,id DESC LIMIT 100 OFFSET ${(filters.page-1)*100}`);
 return {events:rows.map(dto),total:Number(totals[0]?.count??0n)};
}
export async function activityDetail(tx:Prisma.TransactionClient,wid:string,key:string) {
 const invoiceEvents=await invoiceHistoryAvailable(tx);
 const separator=key.indexOf(":"),source=key.slice(0,separator),id=key.slice(separator+1);
 const rows=await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${projection(wid,invoiceEvents)}) activity WHERE source=${source} AND id=${id} LIMIT 1`);
 return rows[0]?dto(rows[0]):null;
}
