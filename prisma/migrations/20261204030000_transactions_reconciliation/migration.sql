BEGIN;

-- CreateTable
CREATE TABLE "transaction_finance_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" TEXT,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_finance_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_entries" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(240) NOT NULL,
    "reference_key" VARCHAR(64) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "amount_minor" INTEGER,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "component_key" VARCHAR(300) NOT NULL,
    "bound_order_id" TEXT,
    "bound_line_id" UUID,
    "source_bound" BOOLEAN NOT NULL DEFAULT false,
    "replacement_revision_id" UUID,
    "source_snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "current_allocation" INTEGER NOT NULL DEFAULT 0,
    "recorded_by_id" TEXT NOT NULL,
    "recorded_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_allocations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entry_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_allocation_parts" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "allocation_id" UUID NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID,
    "category" VARCHAR(40) NOT NULL,
    "component_key" VARCHAR(300) NOT NULL,
    "amount_minor" INTEGER NOT NULL,

    CONSTRAINT "transaction_allocation_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "entry_id" UUID,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID,
    "fingerprint" VARCHAR(64),
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transaction_finance_grants_actor_idx" ON "transaction_finance_grants"("workspace_id", "shop_id", "user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_finance_grants_scope_key" ON "transaction_finance_grants"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_finance_grants_request_key" ON "transaction_finance_grants"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "transaction_entries_shop_date_idx" ON "transaction_entries"("workspace_id", "shop_id", "occurred_at");

-- CreateIndex
CREATE INDEX "transaction_entries_order_category_idx" ON "transaction_entries"("bound_order_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_entries_scope_key" ON "transaction_entries"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_entries_source_reference_key" ON "transaction_entries"("workspace_id", "shop_id", "source", "reference_key");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_allocations_scope_key" ON "transaction_allocations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_allocations_number_key" ON "transaction_allocations"("entry_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_allocations_request_key" ON "transaction_allocations"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "transaction_allocation_parts_order_idx" ON "transaction_allocation_parts"("workspace_id", "order_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_events_sequence_key" ON "transaction_events"("sequence");

-- CreateIndex
CREATE INDEX "transaction_events_history_idx" ON "transaction_events"("workspace_id", "shop_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_events_request_key" ON "transaction_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "transaction_finance_grants" ADD CONSTRAINT "transaction_finance_grants_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_bound_order_id_workspace_id_fkey" FOREIGN KEY ("bound_order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_bound_line_id_workspace_id_fkey" FOREIGN KEY ("bound_line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_replacement_revision_id_workspace_id_fkey" FOREIGN KEY ("replacement_revision_id", "workspace_id") REFERENCES "customer_replacement_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_allocations" ADD CONSTRAINT "transaction_allocations_entry_id_workspace_id_fkey" FOREIGN KEY ("entry_id", "workspace_id") REFERENCES "transaction_entries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_allocation_parts" ADD CONSTRAINT "transaction_allocation_parts_allocation_id_workspace_id_fkey" FOREIGN KEY ("allocation_id", "workspace_id") REFERENCES "transaction_allocations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_allocation_parts" ADD CONSTRAINT "transaction_allocation_parts_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_allocation_parts" ADD CONSTRAINT "transaction_allocation_parts_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_events" ADD CONSTRAINT "transaction_events_entry_id_workspace_id_fkey" FOREIGN KEY ("entry_id", "workspace_id") REFERENCES "transaction_entries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "transaction_events" ADD CONSTRAINT "transaction_events_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE FUNCTION pp_transaction_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT COALESCE(NULLIF(current_setting('peppypress.transaction_now',true),''),CURRENT_TIMESTAMP::text)::timestamptz
$$;
CREATE FUNCTION pp_transaction_authorised(wid text,sid text,owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(current_setting('peppypress.transaction_workspace',true)=wid AND EXISTS(
 SELECT 1 FROM shops shop JOIN workspaces workspace ON workspace.id=shop.workspace_id
 JOIN "user" merchant ON merchant.id=workspace.owner_id JOIN "user" actor ON actor.id=current_setting('peppypress.transaction_actor',true)
 LEFT JOIN workspace_memberships member ON member.workspace_id=workspace.id AND member.user_id=actor.id
 WHERE shop.id=sid AND shop.workspace_id=wid AND merchant.role='seller' AND merchant."emailVerified" AND NOT COALESCE(merchant.banned,false)
 AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND actor.role IN('seller','admin')
 AND (actor.id=workspace.owner_id AND actor.role='seller' OR NOT owner_only AND member.role='operator' AND EXISTS(
 SELECT 1 FROM transaction_finance_grants permission WHERE permission.workspace_id=wid AND permission.shop_id=sid AND permission.user_id=actor.id AND permission.revoked_at IS NULL AND permission.expires_at>pp_transaction_time()))),false)
$$;

ALTER TABLE transaction_entries ADD CONSTRAINT transaction_entries_values_check CHECK(
 status IN('confirmed','estimate') AND category IN('gross','discount','buyer_postage','other_income','tax','marketplace_fee','supplier_production','supplier_postage','refund','reprint','other_cost','supplier_charge')
 AND (amount_minor IS NULL AND status='estimate' OR amount_minor BETWEEN 0 AND 2000000000) AND (status='estimate' OR amount_minor IS NOT NULL)
 AND currency~'^[A-Z]{3}$' AND divisor IN(1,10,100,1000,10000) AND fingerprint~'^[a-f0-9]{64}$' AND reference_key~'^[a-f0-9]{64}$'
 AND current_allocation>=0 AND length(btrim(reference))>0 AND length(btrim(description))>0 AND length(btrim(evidence))>0 AND jsonb_typeof(source_snapshot)='object'
 AND (bound_line_id IS NULL OR bound_order_id IS NOT NULL));
ALTER TABLE transaction_allocations ADD CONSTRAINT transaction_allocations_values_check CHECK(number>0 AND fingerprint~'^[a-f0-9]{64}$' AND length(btrim(reason))>0);
ALTER TABLE transaction_allocation_parts ADD CONSTRAINT transaction_allocation_parts_values_check CHECK(amount_minor BETWEEN 0 AND 2000000000 AND category IN('gross','discount','buyer_postage','other_income','tax','marketplace_fee','supplier_production','supplier_postage','refund','reprint','other_cost'));
CREATE UNIQUE INDEX transaction_allocation_parts_component_key ON transaction_allocation_parts(allocation_id,order_id,(COALESCE(line_id::text,'')),category);
-- One supplier account bill cannot be imported once for each shop and inflate workspace costs.
CREATE UNIQUE INDEX transaction_entries_supplier_reference_key ON transaction_entries(workspace_id,source,reference_key) WHERE source='supplier_statement';

CREATE FUNCTION pp_transaction_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Financial authority history is retained';END IF;
 IF NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id,true) THEN RAISE EXCEPTION 'Only current merchant owner grants finance reconciliation authority';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR NEW.revoked_at IS NOT NULL OR NEW.expires_at<=pp_transaction_time() OR NEW.expires_at>pp_transaction_time()+interval '31 days' OR length(btrim(NEW.reason))=0 OR NOT EXISTS(
   SELECT 1 FROM workspace_memberships membership JOIN "user" person ON person.id=membership.user_id WHERE membership.workspace_id=NEW.workspace_id AND membership.user_id=NEW.user_id AND membership.role='operator' AND person."emailVerified" AND NOT COALESCE(person.banned,false) AND person.role IN('seller','admin')) THEN RAISE EXCEPTION 'Explicit finite grant requires an active verified named Operator';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by_id']) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) THEN RAISE EXCEPTION 'Financial grant scope and original authority are immutable';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER transaction_finance_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON transaction_finance_grants FOR EACH ROW EXECUTE FUNCTION pp_transaction_grant_guard();

CREATE FUNCTION pp_transaction_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NEW.source NOT IN('supplier_statement','marketplace_statement','merchant_record') OR NEW.category NOT IN('marketplace_fee','supplier_production','supplier_postage','supplier_charge','reprint','other_cost') OR NEW.status='estimate' AND NEW.bound_order_id IS NULL THEN RAISE EXCEPTION 'Manual financial records are explicit supported costs; receipt income and refunds retain their canonical sources';END IF;
 END IF;
 IF NEW.category='reprint' THEN
  SELECT * INTO replacement_revision FROM customer_replacement_revisions WHERE id=NEW.replacement_revision_id AND workspace_id=NEW.workspace_id;
  SELECT customer_case.* INTO selected_case FROM customer_cases customer_case JOIN customer_replacements replacement ON replacement.case_id=customer_case.id AND replacement.workspace_id=customer_case.workspace_id WHERE replacement.id=replacement_revision.replacement_id AND customer_case.workspace_id=NEW.workspace_id;
  IF replacement_revision.id IS NULL OR selected_case.shop_id IS DISTINCT FROM NEW.shop_id OR selected_case.order_id IS DISTINCT FROM NEW.bound_order_id OR replacement_revision.snapshot->>'lineId' IS DISTINCT FROM NEW.bound_line_id::text OR NEW.component_key IS DISTINCT FROM 'reprint:'||replacement_revision.replacement_id::text OR NOT EXISTS(SELECT 1 FROM approval_requests approval WHERE approval.id=replacement_revision.approval_request_id AND approval.workspace_id=NEW.workspace_id AND approval.status='approved') THEN RAISE EXCEPTION 'Reprint cost pins the exact approved replacement proposal, original sale and line';END IF;
 ELSIF NEW.replacement_revision_id IS NOT NULL THEN RAISE EXCEPTION 'Only a reprint cost links a replacement revision';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transaction_entry_guard BEFORE INSERT OR UPDATE OR DELETE ON transaction_entries FOR EACH ROW EXECUTE FUNCTION pp_transaction_entry_guard();

CREATE FUNCTION pp_transaction_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_entry transaction_entries;selected_allocation transaction_allocations;selected_order orders;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial allocation revisions and their component breakdown are append only';END IF;
 IF TG_TABLE_NAME='transaction_allocations' THEN
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR NOT pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR selected_entry.amount_minor IS NULL OR NEW.number<>selected_entry.current_allocation+1 OR selected_entry.source_bound AND selected_entry.current_allocation>0 THEN RAISE EXCEPTION 'Current shop authority and exact next allocation of a known charge required';END IF;
 ELSE
  SELECT * INTO selected_allocation FROM transaction_allocations WHERE id=NEW.allocation_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=selected_allocation.entry_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_order FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR NOT pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR selected_order.shop_id IS DISTINCT FROM selected_entry.shop_id OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=selected_entry.shop_id) THEN RAISE EXCEPTION 'Charge components must match the authorised shop and imported order';END IF;
  IF selected_allocation.number<>selected_entry.current_allocation+1 THEN RAISE EXCEPTION 'A committed allocation cannot gain components; create a new audited allocation revision';END IF;
  IF NEW.line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions line JOIN etsy_order_receipts receipt ON receipt.id=line.receipt_id AND receipt.workspace_id=line.workspace_id WHERE line.id=NEW.line_id AND line.workspace_id=NEW.workspace_id AND receipt.order_id=NEW.order_id) THEN RAISE EXCEPTION 'Allocated line belongs to this exact purchased receipt';END IF;
  IF selected_entry.source_bound AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id) THEN RAISE EXCEPTION 'Stable source identities cannot be reassigned';END IF;
  IF selected_entry.category='supplier_charge' AND NEW.category NOT IN('supplier_production','supplier_postage') OR selected_entry.category<>'supplier_charge' AND NEW.category<>selected_entry.category THEN RAISE EXCEPTION 'A breakdown attributes the original cost category; combined supplier bills split only production and supplier postage';END IF;
  IF NEW.category='reprint' AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id OR NEW.component_key<>selected_entry.component_key) THEN RAISE EXCEPTION 'Reprint charges remain tied to their exact approved replacement';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER transaction_allocation_guard BEFORE INSERT OR UPDATE OR DELETE ON transaction_allocations FOR EACH ROW EXECUTE FUNCTION pp_transaction_allocation_guard();
CREATE TRIGGER transaction_allocation_part_guard BEFORE INSERT OR UPDATE OR DELETE ON transaction_allocation_parts FOR EACH ROW EXECUTE FUNCTION pp_transaction_allocation_guard();

CREATE FUNCTION pp_transaction_complete_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_entry_id uuid;selected_entry transaction_entries;invalid boolean;
BEGIN
 IF TG_TABLE_NAME='transaction_entries' THEN selected_entry_id:=NEW.id;
 ELSIF TG_TABLE_NAME='transaction_allocations' THEN selected_entry_id:=NEW.entry_id;
 ELSE SELECT entry_id INTO selected_entry_id FROM transaction_allocations WHERE id=NEW.allocation_id;END IF;
 SELECT * INTO selected_entry FROM transaction_entries WHERE id=selected_entry_id;
 IF selected_entry.id IS NULL THEN RETURN NULL;END IF;
 SELECT EXISTS(SELECT 1 FROM transaction_allocations allocation LEFT JOIN transaction_allocation_parts part ON part.allocation_id=allocation.id AND part.workspace_id=allocation.workspace_id WHERE allocation.entry_id=selected_entry_id GROUP BY allocation.id HAVING count(part.id)=0 OR sum(part.amount_minor) IS DISTINCT FROM selected_entry.amount_minor::bigint) INTO invalid;
 IF invalid OR selected_entry.current_allocation IS DISTINCT FROM (SELECT COALESCE(max(number),0) FROM transaction_allocations WHERE entry_id=selected_entry_id) THEN RAISE EXCEPTION 'Every saved financial allocation must reconcile exactly to its one immutable parent charge';END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transaction_entry_allocation_complete AFTER INSERT OR UPDATE ON transaction_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_transaction_complete_allocation();
CREATE CONSTRAINT TRIGGER transaction_allocation_complete AFTER INSERT ON transaction_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_transaction_complete_allocation();
CREATE CONSTRAINT TRIGGER transaction_part_allocation_complete AFTER INSERT ON transaction_allocation_parts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_transaction_complete_allocation();

CREATE FUNCTION pp_transaction_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial recording and allocation decisions are append only';END IF;
 IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id) OR NEW.event NOT IN('source_recorded','entry_recorded','record_confirmed','allocated','grant_created','grant_revoked') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Current authenticated exact-shop financial audit required';END IF;
 IF NEW.entry_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM transaction_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Financial history matches this exact shop and source entry';END IF;
 IF NEW.event IN('grant_created','grant_revoked') AND NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id,true) THEN RAISE EXCEPTION 'Only owner records named financial authority';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transaction_event_guard BEFORE INSERT OR UPDATE OR DELETE ON transaction_events FOR EACH ROW EXECUTE FUNCTION pp_transaction_event_guard();

COMMIT;
