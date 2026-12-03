BEGIN;

-- PP-039 adds shop-wide cash movements and service charges to the existing
-- immutable ledger. They do not allocate to merchant orders or affect trading
-- contribution. No historical observation, reference or allocation is changed.
ALTER TABLE transaction_entries DROP CONSTRAINT transaction_entries_values_check;
ALTER TABLE transaction_entries ADD CONSTRAINT transaction_entries_values_check CHECK(
 status IN('confirmed','estimate') AND category IN('gross','discount','buyer_postage','other_income','tax','marketplace_fee','supplier_production','supplier_postage','refund','reprint','other_cost','supplier_charge','payout_in','payout_out','peppypress_service_charge')
 AND (amount_minor IS NULL AND status='estimate' OR amount_minor BETWEEN 0 AND 2000000000) AND (status='estimate' OR amount_minor IS NOT NULL)
 AND currency~'^[A-Z]{3}$' AND divisor IN(1,10,100,1000,10000) AND fingerprint~'^[a-f0-9]{64}$' AND reference_key~'^[a-f0-9]{64}$'
 AND current_allocation>=0 AND length(btrim(reference))>0 AND length(btrim(description))>0 AND length(btrim(evidence))>0 AND jsonb_typeof(source_snapshot)='object'
 AND (bound_line_id IS NULL OR bound_order_id IS NOT NULL)
 AND (category NOT IN('payout_in','payout_out','peppypress_service_charge') OR status='confirmed' AND NOT source_bound AND bound_order_id IS NULL AND bound_line_id IS NULL AND replacement_revision_id IS NULL AND current_allocation=0));

CREATE OR REPLACE FUNCTION pp_transaction_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt etsy_order_receipts;transaction_line etsy_order_transactions;refund_execution order_refund_executions;replacement_revision customer_replacement_revisions;selected_case customer_cases;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Original financial observations are immutable';END IF;
 IF NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id) THEN RAISE EXCEPTION 'Current exact-shop financial authority required';END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'current_allocation') IS DISTINCT FROM (to_jsonb(OLD)-'current_allocation') OR NEW.current_allocation<>OLD.current_allocation+1 OR NEW.source_bound AND OLD.current_allocation>0 OR NOT EXISTS(SELECT 1 FROM transaction_allocations allocation WHERE allocation.entry_id=NEW.id AND allocation.workspace_id=NEW.workspace_id AND allocation.number=NEW.current_allocation) THEN RAISE EXCEPTION 'Only an explicit reconciled allocation can advance; original amount, date, reference and source are retained';END IF;
  RETURN NEW;
 END IF;
 IF NEW.recorded_by_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR NEW.current_allocation<>0 OR NEW.occurred_at>pp_transaction_time() THEN RAISE EXCEPTION 'Authenticated recording and actual source date required';END IF;
 IF NEW.bound_order_id IS NOT NULL THEN
  SELECT * INTO receipt FROM etsy_order_receipts WHERE workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.bound_order_id;
  IF receipt.id IS NULL THEN RAISE EXCEPTION 'Financial source belongs to this exact shop and imported receipt';END IF;
  IF NEW.bound_line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions WHERE id=NEW.bound_line_id AND workspace_id=NEW.workspace_id AND receipt_id=receipt.id) THEN RAISE EXCEPTION 'Financial line belongs to this exact purchased receipt';END IF;
 END IF;
 IF NEW.source_bound THEN
  IF NEW.bound_order_id IS NULL OR NEW.source NOT IN('etsy_receipt','expectation','pricing_estimate','etsy_refund','manual_refund','replacement_estimate') THEN RAISE EXCEPTION 'Canonical source facts need their exact order and supported retained source';END IF;
  IF NEW.source IN('expectation','pricing_estimate','replacement_estimate') AND NEW.status<>'estimate' THEN RAISE EXCEPTION 'A pricing or replacement approval is only an estimate, never an incurred charge';END IF;
  IF NEW.source IN('etsy_refund','manual_refund') THEN
   SELECT * INTO refund_execution FROM order_refund_executions WHERE id::text=NEW.source_snapshot->>'executionId' AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.bound_order_id;
   IF NEW.category<>'refund' OR NEW.status<>'confirmed' OR refund_execution.id IS NULL OR refund_execution.status<>'confirmed' OR refund_execution.external_reference<>NEW.reference OR refund_execution.amount_minor<>NEW.amount_minor OR refund_execution.currency<>NEW.currency OR refund_execution.divisor<>NEW.divisor OR refund_execution.completed_at IS DISTINCT FROM NEW.occurred_at OR (refund_execution.channel='etsy_manual')<>(NEW.source='etsy_refund') THEN RAISE EXCEPTION 'Only one exact confirmed PP037 refund reference has financial effect';END IF;
  END IF;
  IF NEW.source='etsy_receipt' AND NEW.category NOT IN('gross','discount','buyer_postage','other_income','tax') THEN RAISE EXCEPTION 'Receipt income facts cannot invent marketplace or supplier charges';END IF;
 ELSE
  IF NEW.source NOT IN('supplier_statement','marketplace_statement','merchant_record') OR NEW.category NOT IN('marketplace_fee','supplier_production','supplier_postage','supplier_charge','reprint','other_cost','payout_in','payout_out','peppypress_service_charge') OR NEW.status='estimate' AND NEW.bound_order_id IS NULL THEN RAISE EXCEPTION 'Manual financial records retain canonical receipt sources; payouts and service charges stay separate from merchant trading';END IF;
 END IF;
 IF NEW.category='reprint' THEN
  SELECT * INTO replacement_revision FROM customer_replacement_revisions WHERE id=NEW.replacement_revision_id AND workspace_id=NEW.workspace_id;
  SELECT customer_case.* INTO selected_case FROM customer_cases customer_case JOIN customer_replacements replacement ON replacement.case_id=customer_case.id AND replacement.workspace_id=customer_case.workspace_id WHERE replacement.id=replacement_revision.replacement_id AND customer_case.workspace_id=NEW.workspace_id;
  IF replacement_revision.id IS NULL OR selected_case.shop_id IS DISTINCT FROM NEW.shop_id OR selected_case.order_id IS DISTINCT FROM NEW.bound_order_id OR replacement_revision.snapshot->>'lineId' IS DISTINCT FROM NEW.bound_line_id::text OR NEW.component_key IS DISTINCT FROM 'reprint:'||replacement_revision.replacement_id::text OR NOT EXISTS(SELECT 1 FROM approval_requests approval WHERE approval.id=replacement_revision.approval_request_id AND approval.workspace_id=NEW.workspace_id AND approval.status='approved') THEN RAISE EXCEPTION 'Reprint cost pins the exact approved replacement proposal, original sale and line';END IF;
 ELSIF NEW.replacement_revision_id IS NOT NULL THEN RAISE EXCEPTION 'Only a reprint cost links a replacement revision';END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION pp_transaction_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_entry transaction_entries;selected_allocation transaction_allocations;selected_order orders;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial allocation revisions and their component breakdown are append only';END IF;
 IF TG_TABLE_NAME='transaction_allocations' THEN
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR selected_entry.category IN('payout_in','payout_out','peppypress_service_charge') OR NOT pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR selected_entry.amount_minor IS NULL OR NEW.number<>selected_entry.current_allocation+1 OR selected_entry.source_bound AND selected_entry.current_allocation>0 THEN RAISE EXCEPTION 'Current shop authority and exact next allocation of a known charge required';END IF;
 ELSE
  SELECT * INTO selected_allocation FROM transaction_allocations WHERE id=NEW.allocation_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=selected_allocation.entry_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_order FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR selected_entry.category IN('payout_in','payout_out','peppypress_service_charge') OR NOT pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR selected_order.shop_id IS DISTINCT FROM selected_entry.shop_id OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=selected_entry.shop_id) THEN RAISE EXCEPTION 'Charge components must match the authorised shop and imported order';END IF;
  IF selected_allocation.number<>selected_entry.current_allocation+1 THEN RAISE EXCEPTION 'A committed allocation cannot gain components; create a new audited allocation revision';END IF;
  IF NEW.line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions line JOIN etsy_order_receipts receipt ON receipt.id=line.receipt_id AND receipt.workspace_id=line.workspace_id WHERE line.id=NEW.line_id AND line.workspace_id=NEW.workspace_id AND receipt.order_id=NEW.order_id) THEN RAISE EXCEPTION 'Allocated line belongs to this exact purchased receipt';END IF;
  IF selected_entry.source_bound AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id) THEN RAISE EXCEPTION 'Stable source identities cannot be reassigned';END IF;
  IF selected_entry.category='supplier_charge' AND NEW.category NOT IN('supplier_production','supplier_postage') OR selected_entry.category<>'supplier_charge' AND NEW.category<>selected_entry.category THEN RAISE EXCEPTION 'A breakdown attributes the original cost category; combined supplier bills split only production and supplier postage';END IF;
  IF NEW.category='reprint' AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id OR NEW.component_key<>selected_entry.component_key) THEN RAISE EXCEPTION 'Reprint charges remain tied to their exact approved replacement';END IF;
 END IF;RETURN NEW;
END $$;

-- Period reports filter occurred_at, not the date that a row was imported.
CREATE INDEX transaction_entries_period_idx ON transaction_entries(workspace_id,shop_id,occurred_at,id);

COMMIT;
