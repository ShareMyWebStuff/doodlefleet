BEGIN;
-- CreateTable
CREATE TABLE "order_cancellations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "case_id" UUID,
    "scope" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_cancellation_lines" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "cancellation_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "original_quantity" INTEGER NOT NULL,
    "is_digital" BOOLEAN NOT NULL,
    "stage" VARCHAR(30) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "order_cancellation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_cancellation_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "cancellation_id" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID,
    "fingerprint" VARCHAR(64),
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_cancellation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_stop_records" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "cancellation_id" UUID NOT NULL,
    "intent_id" UUID NOT NULL,
    "supplier_order_id" VARCHAR(100) NOT NULL,
    "external_reference" VARCHAR(80) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL,
    "request_reference" VARCHAR(2000) NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "requested_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "response_status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "response_at" TIMESTAMPTZ(6),
    "response_reference" VARCHAR(2000),
    "response_evidence" VARCHAR(4000),
    "responded_by_id" TEXT,
    "responded_by_name" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_stop_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_stop_cost_attestations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "cancellation_id" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_stop_cost_attestations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_submission_payloads" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "cancellation_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_submission_payloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refunds" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "case_id" UUID,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refund_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "refund_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "approval_request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refund_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refund_executions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "revision_id" UUID NOT NULL,
    "channel" VARCHAR(40) NOT NULL,
    "external_reference" VARCHAR(240) NOT NULL,
    "reference_key" VARCHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "completed_at" TIMESTAMPTZ(6),
    "recorded_by_id" TEXT NOT NULL,
    "recorded_by_name" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "request_key" UUID NOT NULL,
    "external_evidence" JSONB NOT NULL,

    CONSTRAINT "order_refund_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refund_observations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "source_fingerprint" VARCHAR(64) NOT NULL,
    "refunds" JSONB NOT NULL,
    "total_minor" INTEGER,
    "currency" VARCHAR(3),
    "divisor" INTEGER,
    "issue" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refund_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refund_reconciliations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "observation_id" UUID NOT NULL,
    "allocations" JSONB NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refund_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_refund_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "refund_id" UUID,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID,
    "fingerprint" VARCHAR(64),
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refund_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_cancellations_order_idx" ON "order_cancellations"("workspace_id", "order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_cancellations_scope_key" ON "order_cancellations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_cancellations_request_key" ON "order_cancellations"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "order_cancellation_lines_quantity_idx" ON "order_cancellation_lines"("workspace_id", "line_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_cancellation_lines_line_key" ON "order_cancellation_lines"("cancellation_id", "line_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_cancellation_events_sequence_key" ON "order_cancellation_events"("sequence");

-- CreateIndex
CREATE INDEX "order_cancellation_events_history_idx" ON "order_cancellation_events"("cancellation_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "order_cancellation_events_request_key" ON "order_cancellation_events"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_stop_records_cancellation_id_key" ON "supplier_stop_records"("cancellation_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_stop_records_scope_key" ON "supplier_stop_records"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_stop_records_cancellation_scope_key" ON "supplier_stop_records"("cancellation_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_stop_records_request_key" ON "supplier_stop_records"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_stop_cost_attestations_request_key" ON "supplier_stop_cost_attestations"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_submission_payloads_intent_id_key" ON "supplier_submission_payloads"("intent_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_submission_payloads_intent_scope_key" ON "supplier_submission_payloads"("intent_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refunds_scope_key" ON "order_refunds"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_revisions_approval_request_id_key" ON "order_refund_revisions"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_revisions_scope_key" ON "order_refund_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_revisions_number_key" ON "order_refund_revisions"("refund_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_revisions_approval_scope_key" ON "order_refund_revisions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_revisions_request_key" ON "order_refund_revisions"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_executions_revision_id_key" ON "order_refund_executions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_executions_revision_scope_key" ON "order_refund_executions"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_executions_reference_key" ON "order_refund_executions"("workspace_id", "shop_id", "channel", "reference_key");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_executions_request_key" ON "order_refund_executions"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_observations_scope_key" ON "order_refund_observations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_observations_source_key" ON "order_refund_observations"("order_id", "source_fingerprint");

-- CreateIndex
CREATE INDEX "order_refund_reconciliations_history_idx" ON "order_refund_reconciliations"("observation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_reconciliations_request_key" ON "order_refund_reconciliations"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_events_sequence_key" ON "order_refund_events"("sequence");

-- CreateIndex
CREATE INDEX "order_refund_events_history_idx" ON "order_refund_events"("order_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "order_refund_events_request_key" ON "order_refund_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "order_cancellations" ADD CONSTRAINT "order_cancellations_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_cancellations" ADD CONSTRAINT "order_cancellations_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_cancellation_lines" ADD CONSTRAINT "order_cancellation_lines_cancellation_id_workspace_id_fkey" FOREIGN KEY ("cancellation_id", "workspace_id") REFERENCES "order_cancellations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_cancellation_lines" ADD CONSTRAINT "order_cancellation_lines_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_cancellation_events" ADD CONSTRAINT "order_cancellation_events_cancellation_id_workspace_id_fkey" FOREIGN KEY ("cancellation_id", "workspace_id") REFERENCES "order_cancellations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_stop_records" ADD CONSTRAINT "supplier_stop_records_cancellation_id_workspace_id_fkey" FOREIGN KEY ("cancellation_id", "workspace_id") REFERENCES "order_cancellations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_stop_records" ADD CONSTRAINT "supplier_stop_records_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_stop_cost_attestations" ADD CONSTRAINT "supplier_stop_cost_attestations_cancellation_id_workspace__fkey" FOREIGN KEY ("cancellation_id", "workspace_id") REFERENCES "order_cancellations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_submission_payloads" ADD CONSTRAINT "supplier_submission_payloads_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_revisions" ADD CONSTRAINT "order_refund_revisions_refund_id_workspace_id_fkey" FOREIGN KEY ("refund_id", "workspace_id") REFERENCES "order_refunds"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_revisions" ADD CONSTRAINT "order_refund_revisions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_executions" ADD CONSTRAINT "order_refund_executions_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "order_refund_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_observations" ADD CONSTRAINT "order_refund_observations_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_reconciliations" ADD CONSTRAINT "order_refund_reconciliations_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_reconciliations" ADD CONSTRAINT "order_refund_reconciliations_observation_id_workspace_id_fkey" FOREIGN KEY ("observation_id", "workspace_id") REFERENCES "order_refund_observations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_events" ADD CONSTRAINT "order_refund_events_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_refund_events" ADD CONSTRAINT "order_refund_events_refund_id_workspace_id_fkey" FOREIGN KEY ("refund_id", "workspace_id") REFERENCES "order_refunds"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE FUNCTION pp_order_cancellation_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$SELECT COALESCE(NULLIF(current_setting('peppypress.order_cancellation_now',true),''),CURRENT_TIMESTAMP::text)::timestamptz$$;
CREATE FUNCTION pp_order_cancellation_authorised(wid text,order_value text,actor_value text DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(current_setting('peppypress.order_cancellation_workspace',true)=wid AND current_setting('peppypress.order_cancellation_order',true)=order_value AND (actor_value IS NULL OR actor_value=current_setting('peppypress.order_cancellation_actor',true)) AND EXISTS(
 SELECT 1 FROM orders o JOIN etsy_order_receipts r ON r.order_id=o.id AND r.workspace_id=o.workspace_id JOIN workspaces w ON w.id=o.workspace_id JOIN "user" owner ON owner.id=w.owner_id JOIN "user" actor ON actor.id=current_setting('peppypress.order_cancellation_actor',true) LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id
 WHERE o.id=order_value AND o.workspace_id=wid AND owner."emailVerified" AND NOT owner.banned AND actor."emailVerified" AND NOT actor.banned AND actor.role IN('seller','admin') AND (actor.id=w.owner_id AND actor.role='seller' OR m.role='operator' AND EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.workspace_id=wid AND g.shop_id=o.shop_id AND g.user_id=actor.id AND g.revoked_at IS NULL AND g.expires_at>pp_order_cancellation_time()))),false)
$$;
CREATE FUNCTION pp_order_cancelled_quantity(wid text,line_value uuid) RETURNS integer LANGUAGE sql STABLE AS $$SELECT COALESCE(sum(quantity),0)::integer FROM order_cancellation_lines WHERE workspace_id=wid AND line_id=line_value$$;
CREATE FUNCTION pp_order_cancellation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent order_cancellations;purchased etsy_order_transactions;original integer;context_intent supplier_submission_intents;
BEGIN
 IF TG_OP='DELETE' OR TG_OP='UPDATE' AND TG_TABLE_NAME IN('order_cancellations','order_cancellation_lines','order_cancellation_events','supplier_stop_cost_attestations') THEN RAISE EXCEPTION 'Cancellation scope, quantities and financial attestations are immutable';END IF;
 IF TG_TABLE_NAME='order_cancellations' THEN
  IF NOT pp_order_cancellation_authorised(NEW.workspace_id,NEW.order_id,NEW.creator_id) OR NEW.scope NOT IN('order','lines') OR length(btrim(NEW.reason))=0 OR NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) OR NEW.case_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.order_id) THEN RAISE EXCEPTION 'Exact authorised cancellation order and optional case required';END IF;
 ELSE
  SELECT * INTO parent FROM order_cancellations WHERE id=NEW.cancellation_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR NOT pp_order_cancellation_authorised(parent.workspace_id,parent.order_id) THEN RAISE EXCEPTION 'Current fulfilment authority required for this cancellation';END IF;
  IF TG_TABLE_NAME='order_cancellation_lines' THEN
   SELECT t.* INTO purchased FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=NEW.line_id AND t.workspace_id=NEW.workspace_id AND r.order_id=parent.order_id;
   original:=COALESCE((purchased.original_snapshot->>'quantity')::integer,purchased.quantity);
   IF purchased.id IS NULL OR NEW.quantity<1 OR NEW.original_quantity<>original OR NEW.quantity+pp_order_cancelled_quantity(NEW.workspace_id,NEW.line_id)>original OR NEW.is_digital<>purchased.is_digital OR NEW.stage NOT IN('local_held','supplier_stop_required','needs_reconciliation') THEN RAISE EXCEPTION 'Cancellation cannot exceed remaining exact purchased line quantity';END IF;
  ELSIF TG_TABLE_NAME='order_cancellation_events' THEN
   IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.order_cancellation_actor',true) OR NEW.event NOT IN('recorded','supplier_stop_requested','supplier_stop_response','supplier_cost_attested') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Authenticated immutable cancellation event required';END IF;
  ELSIF TG_TABLE_NAME='supplier_stop_records' THEN
   SELECT * INTO context_intent FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
   IF context_intent.order_id IS DISTINCT FROM parent.order_id OR context_intent.send_started_at IS NULL OR context_intent.supplier_order_id IS DISTINCT FROM NEW.supplier_order_id OR context_intent.external_reference<>NEW.external_reference OR NEW.requested_at>pp_order_cancellation_time() OR NEW.requested_at<context_intent.send_started_at OR NEW.response_status NOT IN('pending','accepted','refused') THEN RAISE EXCEPTION 'Record an external request for the original confirmed supplier order';END IF;
   IF TG_OP='INSERT' AND (NEW.requested_by_id IS DISTINCT FROM current_setting('peppypress.order_cancellation_actor',true) OR NEW.response_status<>'pending') THEN RAISE EXCEPTION 'Supplier stop begins pending, not implicitly accepted';END IF;
   IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.cancellation_id,NEW.intent_id,NEW.supplier_order_id,NEW.external_reference,NEW.requested_at,NEW.request_reference,NEW.requested_by_id,NEW.requested_by_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.cancellation_id,OLD.intent_id,OLD.supplier_order_id,OLD.external_reference,OLD.requested_at,OLD.request_reference,OLD.requested_by_id,OLD.requested_by_name,OLD.request_key,OLD.created_at) OR NEW.revision<>OLD.revision+1 OR NEW.responded_by_id IS DISTINCT FROM current_setting('peppypress.order_cancellation_actor',true) OR NEW.response_at IS NULL OR NEW.response_at>pp_order_cancellation_time() OR NEW.response_at<NEW.requested_at OR length(btrim(NEW.response_reference))=0 OR length(btrim(NEW.response_evidence))=0) THEN RAISE EXCEPTION 'Stop responses preserve original request and actual dated evidence';END IF;
  ELSIF TG_TABLE_NAME='supplier_stop_cost_attestations' THEN
   IF NOT COALESCE(pp_etsy_import_owner(NEW.workspace_id,current_setting('peppypress.order_cancellation_actor',true)),false) OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.order_cancellation_actor',true) OR jsonb_typeof(NEW.snapshot)<>'object' OR NEW.snapshot->>'costMinor'!~'^[0-9]+$' OR NEW.snapshot->>'currency'!~'^[A-Z]{3}$' OR NEW.snapshot->>'recoveryStatus' NOT IN('unknown','not_recoverable','requested','confirmed') OR NEW.snapshot->>'recoveryStatus'='unknown' AND NEW.snapshot->>'recoveryMinor' IS NOT NULL OR NEW.snapshot->>'recoveryStatus'='not_recoverable' AND NEW.snapshot->>'recoveryMinor' IS DISTINCT FROM '0' OR NEW.snapshot->>'recoveryStatus'='confirmed' AND NEW.snapshot->>'recoveryMinor' IS NULL OR NEW.snapshot->>'divisor' NOT IN('1','10','100','1000','10000') THEN RAISE EXCEPTION 'Only owner attests exact supplier cost and recovery separately from a buyer refund';END IF;
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER order_cancellation_guard BEFORE INSERT OR UPDATE OR DELETE ON order_cancellations FOR EACH ROW EXECUTE FUNCTION pp_order_cancellation_guard();
CREATE TRIGGER order_cancellation_line_guard BEFORE INSERT OR UPDATE OR DELETE ON order_cancellation_lines FOR EACH ROW EXECUTE FUNCTION pp_order_cancellation_guard();
CREATE TRIGGER order_cancellation_event_guard BEFORE INSERT OR UPDATE OR DELETE ON order_cancellation_events FOR EACH ROW EXECUTE FUNCTION pp_order_cancellation_guard();
CREATE TRIGGER supplier_stop_record_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_stop_records FOR EACH ROW EXECUTE FUNCTION pp_order_cancellation_guard();
CREATE TRIGGER supplier_stop_cost_attestation_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_stop_cost_attestations FOR EACH ROW EXECUTE FUNCTION pp_order_cancellation_guard();

CREATE FUNCTION pp_supplier_submission_payload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original supplier_submission_intents;item jsonb;reviewed jsonb;purchased etsy_order_transactions;expected integer;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'The exact supplier send payload is retained';END IF;
 SELECT * INTO original FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
 IF original.id IS NULL OR original.send_started_at IS NOT NULL OR NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,original.shop_id),false) OR NEW.snapshot_hash!~'^[a-f0-9]{64}$' OR NEW.cancellation_fingerprint!~'^[a-f0-9]{64}$' OR (NEW.snapshot-ARRAY['lines','readinessFingerprint']) IS DISTINCT FROM (original.snapshot-ARRAY['lines','readinessFingerprint']) OR jsonb_array_length(NEW.snapshot->'lines')<1 THEN RAISE EXCEPTION 'Only an exact strictly subtractive unsent supplier payload may be pinned';END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.intent_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.intent_id,OLD.created_at) THEN RAISE EXCEPTION 'Supplier send payload identity is retained';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(NEW.snapshot->'lines'))<>(SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(NEW.snapshot->'lines') x) THEN RAISE EXCEPTION 'Each remaining physical line appears once';END IF;
 FOR reviewed IN SELECT value FROM jsonb_array_elements(original.snapshot->'lines') LOOP
  SELECT * INTO purchased FROM etsy_order_transactions WHERE id::text=reviewed->>'lineId' AND workspace_id=NEW.workspace_id;
  expected:=LEAST((reviewed->>'quantity')::integer,GREATEST(0,COALESCE((purchased.original_snapshot->>'quantity')::integer,purchased.quantity)-pp_order_cancelled_quantity(NEW.workspace_id,purchased.id)));
  SELECT value INTO item FROM jsonb_array_elements(NEW.snapshot->'lines') WHERE value->>'lineId'=reviewed->>'lineId';
  IF expected=0 AND item IS NOT NULL OR expected>0 AND (item IS NULL OR (item->>'quantity')::integer<>expected OR item-'quantity' IS DISTINCT FROM reviewed-'quantity') THEN RAISE EXCEPTION 'Only cancelled copies may be removed from the exact original reviewed file and specifications';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.snapshot->'lines') line WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(original.snapshot->'lines') saved WHERE saved->>'lineId'=line->>'lineId')) THEN RAISE EXCEPTION 'No new supplier line may be added without review';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_submission_payload_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_submission_payloads FOR EACH ROW EXECUTE FUNCTION pp_supplier_submission_payload_guard();

-- Keep the PP034 irreversible send fence; validate the effective remaining
-- quantities rather than requiring a cancelled physical line in the payload.
CREATE OR REPLACE FUNCTION pp_supplier_submission_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;purchased etsy_order_transactions;copies bigint:=0;selected jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier intent history is retained';END IF;
 IF NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,NEW.shop_id),false) OR NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Supplier intent belongs to this authorised exact shop';END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.order_id,NEW.shop_id,NEW.provider,NEW.external_reference,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.order_id,OLD.shop_id,OLD.provider,OLD.external_reference,OLD.request_key,OLD.created_at) OR OLD.send_started_at IS NOT NULL AND (NEW.send_started_at,NEW.connection_id,NEW.connection_generation,NEW.requester_id,NEW.requester_name,NEW.grant_id,NEW.review_fingerprint,NEW.snapshot,NEW.snapshot_hash) IS DISTINCT FROM (OLD.send_started_at,OLD.connection_id,OLD.connection_generation,OLD.requester_id,OLD.requester_name,OLD.grant_id,OLD.review_fingerprint,OLD.snapshot,OLD.snapshot_hash) OR OLD.supplier_order_id IS NOT NULL AND NEW.supplier_order_id IS DISTINCT FROM OLD.supplier_order_id THEN RAISE EXCEPTION 'Original consent, reference, fence and confirmed supplier identity cannot be replaced';END IF;
 ELSE IF NEW.status<>'queued' OR NEW.send_started_at IS NOT NULL OR NEW.supplier_order_id IS NOT NULL OR NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) THEN RAISE EXCEPTION 'A new intent is queued before any network call';END IF;END IF;
 IF TG_OP='INSERT' OR NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.send_started_at IS NOT NULL AND OLD.send_started_at IS NULL THEN
  IF NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) OR NOT EXISTS(SELECT 1 FROM supplier_account_connections c JOIN supplier_shop_fulfilment f ON f.connection_id=c.id AND f.workspace_id=c.workspace_id WHERE c.id=NEW.connection_id AND c.workspace_id=NEW.workspace_id AND c.generation=NEW.connection_generation AND f.shop_id=NEW.shop_id) OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts r JOIN orders o ON o.id=r.order_id AND o.workspace_id=r.workspace_id WHERE r.order_id=NEW.order_id AND r.workspace_id=NEW.workspace_id AND r.is_paid AND NOT r.is_shipped AND o.status NOT IN('cancelled','unpaid','refunded','partially_refunded')) THEN RAISE EXCEPTION 'An open paid receipt and pinned connection are required immediately before submission';END IF;
  IF NEW.grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.id=NEW.grant_id AND g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.requester_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'Original shop grant must remain current';END IF;
  SELECT snapshot INTO selected FROM supplier_submission_payloads WHERE intent_id=NEW.id AND workspace_id=NEW.workspace_id;
  IF NEW.send_started_at IS NOT NULL AND selected IS NULL THEN RAISE EXCEPTION 'Persist the exact effective supplier payload before the send fence';END IF;
  selected:=COALESCE(selected,NEW.snapshot);
  IF jsonb_typeof(selected->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(selected->'lines')<1 OR selected->>'orderId' IS DISTINCT FROM NEW.order_id OR selected->>'shopId' IS DISTINCT FROM NEW.shop_id OR selected->>'connectionId' IS DISTINCT FROM NEW.connection_id::text THEN RAISE EXCEPTION 'Pin exact remaining physical scope and connection';END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(selected->'lines'))<>(SELECT count(DISTINCT value->>'lineId') FROM jsonb_array_elements(selected->'lines')) OR jsonb_array_length(selected->'lines')<>(SELECT count(*) FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE r.order_id=NEW.order_id AND t.workspace_id=NEW.workspace_id AND NOT t.is_digital AND COALESCE((t.original_snapshot->>'quantity')::integer,t.quantity)>pp_order_cancelled_quantity(NEW.workspace_id,t.id)) THEN RAISE EXCEPTION 'Every uncancelled physical transaction appears exactly once';END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(selected->'lines') LOOP
   SELECT t.* INTO purchased FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=(item->>'lineId')::uuid AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id AND NOT t.is_digital;
   IF purchased.id IS NULL OR (item->>'quantity')::integer<1 OR COALESCE((purchased.original_snapshot->>'quantity')::integer,purchased.quantity)-pp_order_cancelled_quantity(NEW.workspace_id,purchased.id)<>(item->>'quantity')::integer OR purchased.variant_id::text IS DISTINCT FROM item->>'variantId' OR NOT EXISTS(SELECT 1 FROM artwork_renders a WHERE a.id=(item->'file'->>'renderId')::uuid AND a.workspace_id=NEW.workspace_id AND a.status='completed' AND a.output_key=item->'file'->>'objectKey' AND a.output_sha256=item->'file'->>'checksum' AND a.output_byte_size=(item->'file'->>'byteSize')::integer AND a.output_byte_size<=50000000) THEN RAISE EXCEPTION 'Exact remaining quantity, variant and approved file required';END IF;copies:=copies+(item->>'quantity')::integer;
  END LOOP;
  IF copies>50 THEN RAISE EXCEPTION 'At most fifty physical copies per supplier order';END IF;
 END IF;RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION pp_customer_case_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_cases;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Customer case history is append only';END IF;
 SELECT * INTO c FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id;
 IF c.id IS NULL OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.customer_case_actor',true) OR NOT(pp_customer_case_actor(c.workspace_id,c.shop_id) OR NEW.event='replacement_decided' AND pp_customer_case_reviewer(c.workspace_id,c.id,(NEW.data->>'revisionId')::uuid)) THEN RAISE EXCEPTION 'Scoped authenticated case event required';END IF;
 IF NEW.event NOT IN('created','updated','internal_note','reply_draft_saved','reply_recorded_sent','resolved','reopened','replacement_saved','replacement_review_requested','replacement_approver_authorised','replacement_decided','evidence_added','order_cancellation_recorded') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Supported case event required';END IF;RETURN NEW;
END $$;

-- PP037 financial records never execute a provider refund. Exact approval,
-- externally evidenced completion, and supplier cancellation stay separate.
DO $$DECLARE prior text;BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass;
 EXECUTE 'ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check';
 EXECUTE 'ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (subject_kind=''order_refund'' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND jsonb_typeof(subject_snapshot)=''object''))';
END $$;
CREATE FUNCTION pp_order_refund_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$SELECT COALESCE(NULLIF(current_setting('peppypress.order_refund_now',true),''),CURRENT_TIMESTAMP::text)::timestamptz$$;
CREATE FUNCTION pp_order_refund_actor(wid text,oid text,owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(current_setting('peppypress.order_refund_workspace',true)=wid AND EXISTS(
 SELECT 1 FROM orders o JOIN workspaces w ON w.id=o.workspace_id JOIN "user" owner ON owner.id=w.owner_id JOIN "user" actor ON actor.id=current_setting('peppypress.order_refund_actor',true)
 LEFT JOIN workspace_memberships member ON member.workspace_id=w.id AND member.user_id=actor.id
 WHERE o.id=oid AND o.workspace_id=wid AND owner."emailVerified" AND NOT COALESCE(owner.banned,false) AND owner.role='seller'
 AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND actor.role IN('seller','admin')
 AND (actor.id=w.owner_id OR NOT owner_only AND member.role='operator' AND EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.workspace_id=w.id AND g.shop_id=o.shop_id AND g.user_id=actor.id AND g.action='submit_orders' AND g.revoked_at IS NULL AND g.expires_at>pp_order_refund_time()))),false)
$$;
CREATE FUNCTION pp_order_refund_reviewer(wid text,rid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(current_setting('peppypress.order_refund_workspace',true)=wid AND EXISTS(
 SELECT 1 FROM order_refund_revisions r JOIN approval_requests a ON a.id=r.approval_request_id AND a.workspace_id=r.workspace_id JOIN workspaces w ON w.id=r.workspace_id
 JOIN "user" owner ON owner.id=w.owner_id JOIN "user" actor ON actor.id=current_setting('peppypress.order_refund_actor',true) JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id
 WHERE r.id=rid AND r.workspace_id=wid AND a.subject_kind='order_refund' AND actor.id=a.approver_id AND m.role='reviewer' AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND actor.role IN('seller','admin') AND owner."emailVerified" AND NOT COALESCE(owner.banned,false) AND owner.role='seller' AND a.authorized_by_id=w.owner_id AND a.authorized_at IS NOT NULL),false)
$$;
-- Serialize reservation/decision checks even for independent SQL clients.
CREATE FUNCTION pp_order_refund_budget(wid text,oid text,excluded uuid,needed integer,code text,units integer,allow_unmatched boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE receipt etsy_order_receipts;paid numeric;current_paid numeric;confirmed numeric;reserved numeric;observed numeric;matched numeric:=0;highest uuid;allocation jsonb;execution order_refund_executions;part_sum numeric:=0;source_total numeric:=0;
BEGIN
 PERFORM id FROM workspaces WHERE id=wid FOR UPDATE;
 SELECT * INTO receipt FROM etsy_order_receipts WHERE workspace_id=wid AND order_id=oid;
 IF receipt.id IS NULL OR units<1 OR code !~ '^[A-Z]{3}$' OR receipt.original_snapshot#>>'{totals,grandTotal,currency}' IS DISTINCT FROM code OR receipt.totals#>>'{grandTotal,currency}' IS DISTINCT FROM code THEN RETURN false;END IF;
 paid:=(receipt.original_snapshot#>>'{totals,grandTotal,amount}')::numeric*units/(receipt.original_snapshot#>>'{totals,grandTotal,divisor}')::numeric;
 current_paid:=(receipt.totals#>>'{grandTotal,amount}')::numeric*units/(receipt.totals#>>'{grandTotal,divisor}')::numeric;
 IF paid IS NULL OR paid<0 OR paid<>trunc(paid) OR current_paid IS DISTINCT FROM paid OR needed<1 THEN RETURN false;END IF;
 SELECT COALESCE(sum(amount_minor),0) INTO confirmed FROM order_refund_executions WHERE workspace_id=wid AND order_id=oid AND status='confirmed';
 SELECT COALESCE(sum(r.amount_minor),0) INTO reserved FROM order_refunds f JOIN order_refund_revisions r ON r.refund_id=f.id AND r.workspace_id=f.workspace_id AND r.number=f.current_revision LEFT JOIN approval_requests a ON a.id=r.approval_request_id LEFT JOIN order_refund_executions e ON e.revision_id=r.id WHERE f.workspace_id=wid AND f.order_id=oid AND r.id IS DISTINCT FROM excluded AND (e.status='uncertain' OR e.id IS NULL AND a.status IN('pending','approved'));
 FOR allocation IN SELECT jsonb_array_elements(receipt.refunds) LOOP
  IF allocation#>>'{amount,currency}' IS DISTINCT FROM code THEN RETURN false;END IF;
  part_sum:=(allocation#>>'{amount,amount}')::numeric*units/(allocation#>>'{amount,divisor}')::numeric;
  IF part_sum IS NULL OR part_sum<0 OR part_sum<>trunc(part_sum) THEN RETURN false;END IF;source_total:=source_total+part_sum;
 END LOOP;
 SELECT GREATEST(COALESCE(max(total_minor),0),source_total) INTO observed FROM order_refund_observations WHERE workspace_id=wid AND order_id=oid;
 SELECT id INTO highest FROM order_refund_observations WHERE workspace_id=wid AND order_id=oid AND total_minor=observed ORDER BY source_updated_at DESC,created_at DESC,id DESC LIMIT 1;
 IF EXISTS(SELECT 1 FROM order_refund_observations WHERE workspace_id=wid AND order_id=oid AND (currency IS DISTINCT FROM code OR divisor IS DISTINCT FROM units OR issue IS NOT NULL)) THEN RETURN false;END IF;
 FOR allocation IN SELECT jsonb_array_elements(reconciliation.allocations) FROM order_refund_reconciliations reconciliation WHERE reconciliation.id=(SELECT matched.id FROM order_refund_reconciliations matched JOIN order_refund_events audit ON audit.workspace_id=matched.workspace_id AND audit.order_id=matched.order_id AND audit.request_key=matched.request_key AND audit.event='receipt_reconciled' WHERE matched.observation_id=highest ORDER BY audit.sequence DESC LIMIT 1) LOOP
  SELECT * INTO execution FROM order_refund_executions WHERE id::text=allocation->>'executionId' AND workspace_id=wid AND order_id=oid AND status='confirmed' AND currency=code AND divisor=units;
  IF execution.id IS NOT NULL AND (allocation->>'amountMinor')::numeric<=execution.amount_minor THEN matched:=matched+(allocation->>'amountMinor')::numeric;END IF;
 END LOOP;
 RETURN confirmed+reserved+needed<=paid AND (allow_unmatched OR observed<=matched);
EXCEPTION WHEN invalid_text_representation OR division_by_zero OR numeric_value_out_of_range THEN RETURN false;
END $$;

ALTER TABLE order_refund_revisions ADD CONSTRAINT order_refund_revisions_values_check CHECK(number>0 AND amount_minor BETWEEN 1 AND 2000000000 AND currency~'^[A-Z]{3}$' AND divisor IN(1,10,100,1000,10000) AND snapshot_hash~'^[a-f0-9]{64}$' AND jsonb_typeof(snapshot)='object');
ALTER TABLE order_refund_executions ADD CONSTRAINT order_refund_executions_values_check CHECK(status IN('confirmed','uncertain','not_completed') AND channel IN('etsy_manual','other_manual') AND amount_minor BETWEEN 1 AND 2000000000 AND divisor IN(1,10,100,1000,10000) AND currency~'^[A-Z]{3}$' AND reference_key~'^[a-f0-9]{64}$' AND length(btrim(external_reference))>0 AND (status='confirmed')=(completed_at IS NOT NULL) AND jsonb_typeof(external_evidence)='object');
ALTER TABLE order_refund_observations ADD CONSTRAINT order_refund_observations_values_check CHECK(source_fingerprint~'^[a-f0-9]{64}$' AND jsonb_typeof(refunds)='array' AND (total_minor IS NULL OR total_minor BETWEEN 0 AND 2000000000));
ALTER TABLE order_refund_reconciliations ADD CONSTRAINT order_refund_reconciliations_values_check CHECK(jsonb_typeof(allocations)='array' AND length(btrim(reason))>0);
CREATE FUNCTION pp_order_refund_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE proposal order_refunds;receipt etsy_order_receipts;part jsonb;purchased etsy_order_transactions;scope_count integer;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Refund history and exact financial references are retained';END IF;
 IF TG_TABLE_NAME='order_refunds' THEN
  IF NOT pp_order_refund_actor(NEW.workspace_id,NEW.order_id) OR NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) OR NEW.current_revision<1 THEN RAISE EXCEPTION 'Current exact-shop refund authority required';END IF;
  IF NEW.case_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.order_id) THEN RAISE EXCEPTION 'Refund case belongs to this exact sale';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-'current_revision')<>(to_jsonb(OLD)-'current_revision') OR NEW.current_revision<>OLD.current_revision+1 OR EXISTS(SELECT 1 FROM order_refund_revisions r JOIN order_refund_executions e ON e.revision_id=r.id WHERE r.refund_id=NEW.id AND e.status<>'not_completed')) THEN RAISE EXCEPTION 'Refund identity is immutable; executed proposals cannot silently revise';END IF;
 ELSE
  SELECT * INTO proposal FROM order_refunds WHERE id=NEW.refund_id AND workspace_id=NEW.workspace_id;
  IF proposal.id IS NULL OR NOT pp_order_refund_actor(proposal.workspace_id,proposal.order_id) THEN RAISE EXCEPTION 'Refund revision requires current scoped authority';END IF;
  IF TG_OP='UPDATE' THEN
   IF (to_jsonb(NEW)-'approval_request_id')<>(to_jsonb(OLD)-'approval_request_id') OR OLD.approval_request_id IS NOT NULL OR NEW.approval_request_id IS NULL OR NOT EXISTS(SELECT 1 FROM approval_requests a WHERE a.id=NEW.approval_request_id AND a.workspace_id=NEW.workspace_id AND a.subject_kind='order_refund' AND a.subject_snapshot-ARRAY['orderRefundContext','snapshotHash']=NEW.snapshot) THEN RAISE EXCEPTION 'Exact financial revision is immutable';END IF;
  ELSE
   SELECT * INTO receipt FROM etsy_order_receipts WHERE workspace_id=NEW.workspace_id AND order_id=proposal.order_id;
   IF NEW.snapshot->>'externalRecordOnly'='true' AND NOT pp_order_refund_actor(NEW.workspace_id,proposal.order_id,true) THEN RAISE EXCEPTION 'Only owner records an existing external financial fact; Operators cannot create retrospective execution authority';END IF;
   IF NEW.number<>proposal.current_revision OR NEW.snapshot->>'refundId'<>proposal.id::text OR NEW.snapshot->>'orderId'<>proposal.order_id OR NEW.snapshot->>'shopId'<>proposal.shop_id OR NEW.snapshot->>'receiptId'<>receipt.receipt_id OR NEW.snapshot->>'externalShopId'<>receipt.external_shop_id OR NEW.snapshot->>'caseId' IS DISTINCT FROM proposal.case_id::text OR (NEW.snapshot->>'revision')::integer<>NEW.number OR (NEW.snapshot->>'amountMinor')::integer<>NEW.amount_minor OR NEW.snapshot->>'currency'<>NEW.currency OR (NEW.snapshot->>'divisor')::integer<>NEW.divisor OR NEW.creator_id IS DISTINCT FROM current_setting('peppypress.order_refund_actor',true) OR NEW.snapshot->>'approvalDoesNotMoveMoney'<>'true' THEN RAISE EXCEPTION 'Exact original sale and financial amount snapshot required';END IF;
   IF jsonb_typeof(NEW.snapshot->'lines')<>'array' OR jsonb_array_length(NEW.snapshot->'lines')>100 THEN RAISE EXCEPTION 'Bounded affected line quantities required';END IF;
   SELECT count(DISTINCT p->>'lineId') INTO scope_count FROM jsonb_array_elements(NEW.snapshot->'lines') p;
   IF scope_count<>jsonb_array_length(NEW.snapshot->'lines') THEN RAISE EXCEPTION 'Each affected line appears once';END IF;
   FOR part IN SELECT jsonb_array_elements(NEW.snapshot->'lines') LOOP
    SELECT * INTO purchased FROM etsy_order_transactions WHERE id::text=part->>'lineId' AND workspace_id=NEW.workspace_id AND receipt_id=receipt.id;
    IF purchased.id IS NULL OR part->>'quantity'!~'^[1-9][0-9]*$' OR (part->>'quantity')::numeric>(purchased.original_snapshot->>'quantity')::numeric OR (part->>'purchasedQuantity')::numeric IS DISTINCT FROM (purchased.original_snapshot->>'quantity')::numeric OR part->>'transactionId'<>purchased.transaction_id THEN RAISE EXCEPTION 'Affected refund line is outside this original sale or purchased quantity';END IF;
   END LOOP;
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER order_refund_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refunds FOR EACH ROW EXECUTE FUNCTION pp_order_refund_guard();
CREATE TRIGGER order_refund_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refund_revisions FOR EACH ROW EXECUTE FUNCTION pp_order_refund_guard();

CREATE FUNCTION pp_order_refund_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r order_refund_revisions;proposal order_refunds;owner_value text;actor text:=current_setting('peppypress.order_refund_actor',true);
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.subject_kind='order_refund' THEN RAISE EXCEPTION 'Financial approval history is retained';END IF;RETURN OLD;END IF;
 IF NEW.subject_kind<>'order_refund' THEN RETURN NEW;END IF;
 SELECT * INTO r FROM order_refund_revisions WHERE id::text=NEW.subject_snapshot->'orderRefundContext'->>'revisionId' AND workspace_id=NEW.workspace_id;
 SELECT * INTO proposal FROM order_refunds WHERE id=r.refund_id AND workspace_id=r.workspace_id;SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR NEW.subject_snapshot-ARRAY['orderRefundContext','snapshotHash'] IS DISTINCT FROM r.snapshot OR NEW.subject_snapshot->>'snapshotHash'<>r.snapshot_hash OR NEW.title_version<>r.number THEN RAISE EXCEPTION 'PP005 financial approval pins the exact immutable refund revision';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'pending' OR r.number<>proposal.current_revision OR NEW.requester_id IS DISTINCT FROM actor OR NEW.approver_id<>owner_value AND actor IS DISTINCT FROM owner_value OR NOT pp_order_refund_actor(NEW.workspace_id,proposal.order_id) OR NOT pp_order_refund_budget(NEW.workspace_id,proposal.order_id,r.id,r.amount_minor,r.currency,r.divisor) THEN RAISE EXCEPTION 'Current refund authority and unreserved original payment required';END IF;
 ELSE
  IF (NEW.id,NEW.workspace_id,NEW.subject_kind,NEW.subject_snapshot,NEW.title_version,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.subject_kind,OLD.subject_snapshot,OLD.title_version,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) OR OLD.status<>'pending' THEN RAISE EXCEPTION 'Financial approval snapshot and terminal decision are immutable';END IF;
  IF NEW.status IN('approved','changes_requested') THEN
   IF r.number<>proposal.current_revision OR NEW.approver_id<>actor OR NEW.decision_actor_id<>actor OR NOT(pp_order_refund_actor(NEW.workspace_id,proposal.order_id,true) OR pp_order_refund_reviewer(NEW.workspace_id,r.id)) OR NEW.status='approved' AND NOT pp_order_refund_budget(NEW.workspace_id,proposal.order_id,r.id,r.amount_minor,r.currency,r.divisor) THEN RAISE EXCEPTION 'Only the current named financial approver may decide the exact reserved refund';END IF;
  ELSIF NEW.approver_id IS DISTINCT FROM OLD.approver_id OR NEW.authorized_at IS DISTINCT FROM OLD.authorized_at THEN
   IF NOT pp_order_refund_actor(NEW.workspace_id,proposal.order_id,true) THEN RAISE EXCEPTION 'Only owner authorises named financial Reviewer';END IF;
  ELSIF NOT pp_order_refund_actor(NEW.workspace_id,proposal.order_id) THEN RAISE EXCEPTION 'Financial supersession requires current scoped authority';END IF;
 END IF;
 IF NEW.approver_id<>owner_value AND (NEW.authorized_by_id IS DISTINCT FROM owner_value OR NEW.authorized_at IS NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.approver_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin'))) THEN RAISE EXCEPTION 'Explicit exact named Reviewer authority required; Operator cannot approve refunds';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER order_refund_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_order_refund_approval_guard();

CREATE FUNCTION pp_order_refund_execution_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r order_refund_revisions;proposal order_refunds;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Original refund channel references are retained';END IF;
 SELECT * INTO r FROM order_refund_revisions WHERE id=NEW.revision_id AND workspace_id=NEW.workspace_id;SELECT * INTO proposal FROM order_refunds WHERE id=r.refund_id AND workspace_id=r.workspace_id;
 IF proposal.id IS NULL OR NEW.order_id<>proposal.order_id OR NEW.shop_id<>proposal.shop_id OR NOT pp_order_refund_actor(NEW.workspace_id,NEW.order_id,true) THEN RAISE EXCEPTION 'Only owner records actual external refund evidence for this exact sale';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status NOT IN('confirmed','uncertain') OR r.number<>proposal.current_revision OR NEW.amount_minor<>r.amount_minor OR NEW.currency<>r.currency OR NEW.divisor<>r.divisor OR NEW.recorded_by_id IS DISTINCT FROM current_setting('peppypress.order_refund_actor',true) OR NOT(EXISTS(SELECT 1 FROM approval_requests WHERE id=r.approval_request_id AND status='approved') OR r.approval_request_id IS NULL AND r.snapshot->>'externalRecordOnly'='true') OR NOT pp_order_refund_budget(NEW.workspace_id,NEW.order_id,r.id,NEW.amount_minor,NEW.currency,NEW.divisor,true) THEN RAISE EXCEPTION 'Exact approved refund or explicit prior external fact, and original available payment required';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','completed_at','external_evidence'])<>(to_jsonb(OLD)-ARRAY['status','completed_at','external_evidence']) OR OLD.status<>'uncertain' OR NEW.status NOT IN('confirmed','not_completed') THEN RAISE EXCEPTION 'Resolve an uncertain original reference once; never create another refund blindly';END IF;
 END IF;
 IF NEW.completed_at>pp_order_refund_time() OR NEW.completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_receipts WHERE workspace_id=NEW.workspace_id AND order_id=NEW.order_id AND purchase_at<=NEW.completed_at) OR length(btrim(NEW.external_evidence->>'note'))=0 THEN RAISE EXCEPTION 'Actual external completion after purchase and non-sensitive evidence required';END IF;RETURN NEW;
END $$;
CREATE TRIGGER order_refund_execution_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refund_executions FOR EACH ROW EXECUTE FUNCTION pp_order_refund_execution_guard();

CREATE FUNCTION pp_order_refund_observation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt etsy_order_receipts;expected jsonb;actual jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Provider refund observations are immutable snapshots, not refund executions';END IF;
 SELECT * INTO receipt FROM etsy_order_receipts WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id;
 IF receipt.id IS NULL OR NOT EXISTS(SELECT 1 FROM etsy_receipt_jobs job WHERE job.id=current_setting('peppypress.receipt_job',true)::uuid AND job.workspace_id=NEW.workspace_id AND job.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Verified current receipt ingestion required for external refund observations';END IF;
 SELECT jsonb_agg(value ORDER BY value::text) INTO actual FROM jsonb_array_elements(NEW.refunds);
 SELECT jsonb_agg(value ORDER BY value::text) INTO expected FROM jsonb_array_elements(receipt.refunds);
 IF actual IS DISTINCT FROM expected AND NOT EXISTS(SELECT 1 FROM etsy_receipt_observations observation WHERE observation.receipt_id=receipt.id AND observation.job_id=current_setting('peppypress.receipt_job',true)::uuid AND observation.source_updated_at=NEW.source_updated_at AND observation.source_updated_at>=receipt.source_updated_at AND (SELECT jsonb_agg(value ORDER BY value::text) FROM jsonb_array_elements(observation.data->'receipt'->'refunds')) IS NOT DISTINCT FROM actual) THEN RAISE EXCEPTION 'Refund evidence belongs to this exact canonical or newer verified receipt';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER order_refund_observation_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refund_observations FOR EACH ROW EXECUTE FUNCTION pp_order_refund_observation_guard();

CREATE FUNCTION pp_order_refund_reconciliation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE observation order_refund_observations;part jsonb;execution order_refund_executions;total numeric:=0;distinct_count integer;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'External refund reconciliation attestations are append only';END IF;
 SELECT * INTO observation FROM order_refund_observations WHERE id=NEW.observation_id AND workspace_id=NEW.workspace_id AND order_id=NEW.order_id;
 IF observation.id IS NULL OR observation.issue IS NOT NULL OR observation.total_minor IS NULL OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.order_refund_actor',true) OR NOT pp_order_refund_actor(NEW.workspace_id,NEW.order_id,true) THEN RAISE EXCEPTION 'Only owner reconciles exact retained external financial evidence';END IF;
 SELECT count(DISTINCT value->>'executionId') INTO distinct_count FROM jsonb_array_elements(NEW.allocations);
 IF distinct_count<>jsonb_array_length(NEW.allocations) THEN RAISE EXCEPTION 'Each external reference is matched once per receipt snapshot';END IF;
 FOR part IN SELECT jsonb_array_elements(NEW.allocations) LOOP
  SELECT * INTO execution FROM order_refund_executions WHERE id::text=part->>'executionId' AND workspace_id=NEW.workspace_id AND order_id=NEW.order_id AND status='confirmed' AND currency=observation.currency AND divisor=observation.divisor;
  IF execution.id IS NULL OR part->>'amountMinor'!~'^[1-9][0-9]*$' OR (part->>'amountMinor')::numeric>execution.amount_minor THEN RAISE EXCEPTION 'Only documented exact successful external references may be matched';END IF;total:=total+(part->>'amountMinor')::numeric;
 END LOOP;
 IF total>observation.total_minor THEN RAISE EXCEPTION 'Matched references exceed external receipt evidence';END IF;RETURN NEW;
END $$;
CREATE TRIGGER order_refund_reconciliation_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refund_reconciliations FOR EACH ROW EXECUTE FUNCTION pp_order_refund_reconciliation_guard();

CREATE FUNCTION pp_order_refund_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial decision and external outcome history is append only';END IF;
 IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.order_refund_actor',true) OR NOT(pp_order_refund_actor(NEW.workspace_id,NEW.order_id) OR NEW.event='decided' AND pp_order_refund_reviewer(NEW.workspace_id,(NEW.data->>'revisionId')::uuid)) OR NEW.refund_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_refunds WHERE id=NEW.refund_id AND workspace_id=NEW.workspace_id AND order_id=NEW.order_id) OR NEW.event NOT IN('draft_saved','review_requested','approver_authorised','decided','external_recorded','external_resolved','receipt_reconciled','external_fact_recorded') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Current authenticated scoped financial audit event required';END IF;
 IF NEW.event IN('external_recorded','external_resolved','receipt_reconciled','approver_authorised','external_fact_recorded') AND NOT pp_order_refund_actor(NEW.workspace_id,NEW.order_id,true) THEN RAISE EXCEPTION 'Owner financial attestation authority required';END IF;RETURN NEW;
END $$;
CREATE TRIGGER order_refund_event_guard BEFORE INSERT OR UPDATE OR DELETE ON order_refund_events FOR EACH ROW EXECUTE FUNCTION pp_order_refund_event_guard();

-- A whole-receipt Etsy notification cannot bypass locally cancelled quantities.
DO $$DECLARE definition text;BEGIN
 SELECT pg_get_functiondef('pp_tracking_dispatch_ready(uuid,text,text)'::regprocedure) INTO definition;
 definition:=replace(definition,'SELECT EXISTS(', 'SELECT NOT EXISTS(SELECT 1 FROM order_cancellations cancelled JOIN supplier_tracking_states current_state ON current_state.id=(SELECT state_id FROM supplier_parcels WHERE id=p_parcel AND workspace_id=p_workspace) JOIN supplier_submission_intents current_intent ON current_intent.id=current_state.intent_id AND current_intent.workspace_id=current_state.workspace_id WHERE cancelled.workspace_id=p_workspace AND cancelled.order_id=current_intent.order_id) AND EXISTS(');
 EXECUTE definition;
END $$;
COMMIT;
