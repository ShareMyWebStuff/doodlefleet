BEGIN;
-- CreateTable
CREATE TABLE "shop_dispatch_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" TEXT,
    "revoked_by_name" TEXT,
    "revoke_reason" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_dispatch_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_tracking_states" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "stage" VARCHAR(30) NOT NULL DEFAULT 'unknown',
    "stage_rank" INTEGER NOT NULL DEFAULT 0,
    "supplier_status" VARCHAR(100),
    "carrier" VARCHAR(100),
    "tracking_number" VARCHAR(150),
    "last_confirmed_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(60),
    "poll_status" VARCHAR(30) NOT NULL DEFAULT 'queued',
    "next_poll_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "grant_id" UUID,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_tracking_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_parcels" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "state_id" UUID NOT NULL,
    "reference" VARCHAR(150) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "stage" VARCHAR(30) NOT NULL,
    "carrier" VARCHAR(100) NOT NULL,
    "tracking_number" VARCHAR(150) NOT NULL,
    "scope" JSONB NOT NULL,
    "scope_hash" VARCHAR(64) NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" VARCHAR(2000) NOT NULL,
    "dispatched_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "delivery_evidence" VARCHAR(2000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_parcels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_tracking_observations" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "state_id" UUID NOT NULL,
    "parcel_id" UUID,
    "event" VARCHAR(50) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_tracking_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_dispatch_intents" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "parcel_id" UUID NOT NULL,
    "state_id" UUID NOT NULL,
    "order_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "receipt_id" VARCHAR(80) NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "etsy_user_id" VARCHAR(80) NOT NULL,
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "read_grant_id" UUID,
    "dispatch_grant_id" UUID,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'queued',
    "send_started_at" TIMESTAMPTZ(6),
    "etsy_shipment_id" VARCHAR(80),
    "last_confirmed_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(60),
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_dispatch_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_dispatch_grants_access_idx" ON "shop_dispatch_grants"("workspace_id", "shop_id", "user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "shop_dispatch_grants_scope_key" ON "shop_dispatch_grants"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_dispatch_grants_request_key" ON "shop_dispatch_grants"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tracking_states_intent_id_key" ON "supplier_tracking_states"("intent_id");

-- CreateIndex
CREATE INDEX "supplier_tracking_states_queue_idx" ON "supplier_tracking_states"("poll_status", "next_poll_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tracking_states_scope_key" ON "supplier_tracking_states"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tracking_states_intent_scope_key" ON "supplier_tracking_states"("intent_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_parcels_scope_key" ON "supplier_parcels"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_parcels_reference_key" ON "supplier_parcels"("state_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_parcels_request_key" ON "supplier_parcels"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tracking_observations_sequence_key" ON "supplier_tracking_observations"("sequence");

-- CreateIndex
CREATE INDEX "supplier_tracking_observations_history_idx" ON "supplier_tracking_observations"("state_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tracking_observations_request_key" ON "supplier_tracking_observations"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_dispatch_intents_parcel_id_key" ON "etsy_dispatch_intents"("parcel_id");

-- CreateIndex
CREATE INDEX "etsy_dispatch_intents_queue_idx" ON "etsy_dispatch_intents"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_dispatch_intents_scope_key" ON "etsy_dispatch_intents"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_dispatch_intents_parcel_scope_key" ON "etsy_dispatch_intents"("parcel_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_dispatch_intents_request_key" ON "etsy_dispatch_intents"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_dispatch_intents_remote_key" ON "etsy_dispatch_intents"("shop_id", "receipt_id", "etsy_shipment_id");

-- AddForeignKey
ALTER TABLE "supplier_tracking_states" ADD CONSTRAINT "supplier_tracking_states_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_parcels" ADD CONSTRAINT "supplier_parcels_state_id_workspace_id_fkey" FOREIGN KEY ("state_id", "workspace_id") REFERENCES "supplier_tracking_states"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_tracking_observations" ADD CONSTRAINT "supplier_tracking_observations_state_id_workspace_id_fkey" FOREIGN KEY ("state_id", "workspace_id") REFERENCES "supplier_tracking_states"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_dispatch_intents" ADD CONSTRAINT "etsy_dispatch_intents_parcel_id_workspace_id_fkey" FOREIGN KEY ("parcel_id", "workspace_id") REFERENCES "supplier_parcels"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX shop_dispatch_grants_current_key ON shop_dispatch_grants(workspace_id,shop_id,user_id) WHERE revoked_at IS NULL;

CREATE FUNCTION pp_tracking_actor(p_workspace text,p_shop text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(pp_supplier_order_authorised(p_workspace,p_shop,NULLIF(current_setting('peppypress.supplier_order_actor',true),'')),false);
$$;
CREATE FUNCTION pp_tracking_dispatch_actor(p_workspace text,p_shop text,p_actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT pp_supplier_order_authorised(p_workspace,p_shop,p_actor) AND EXISTS(
  SELECT 1 FROM workspaces w WHERE w.id=p_workspace AND (w.owner_id=p_actor OR EXISTS(
   SELECT 1 FROM shop_dispatch_grants g WHERE g.workspace_id=p_workspace AND g.shop_id=p_shop AND g.user_id=p_actor AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()
  ))
 );
$$;
CREATE FUNCTION pp_tracking_carrier(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE regexp_replace(lower(value),'[^a-z0-9]','','g') WHEN 'dhlexpress' THEN 'dhl' WHEN 'parcelforceworldwide' THEN 'parcelforce' ELSE regexp_replace(lower(value),'[^a-z0-9]','','g') END;
$$;
CREATE FUNCTION pp_tracking_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text:=NULLIF(current_setting('peppypress.supplier_order_actor',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Dispatch grant history is retained'; END IF;
 IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=NEW.workspace_id AND w.owner_id=actor AND u."emailVerified" AND NOT u.banned AND u.role IN('seller','admin')) THEN RAISE EXCEPTION 'Owner dispatch authority required'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by_id<>actor OR NEW.expires_at<=pp_supplier_order_time() OR NEW.expires_at>pp_supplier_order_time()+interval '366 days' OR NEW.revoked_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.user_id AND m.role='operator' AND u."emailVerified" AND NOT u.banned AND u.role IN('seller','admin')) OR NOT EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.user_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) OR NOT pp_tracking_actor(NEW.workspace_id,NEW.shop_id) THEN RAISE EXCEPTION 'Explicit current Operator dispatch grant required'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by_id','revoked_by_name','revoke_reason'])<>(to_jsonb(OLD)-ARRAY['revoked_at','revoked_by_id','revoked_by_name','revoke_reason']) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id<>actor THEN RAISE EXCEPTION 'Dispatch grant issuance is immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp_tracking_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON shop_dispatch_grants FOR EACH ROW EXECUTE FUNCTION pp_tracking_grant_guard();

CREATE FUNCTION pp_tracking_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE submitted supplier_submission_intents;actor text:=NULLIF(current_setting('peppypress.supplier_order_actor',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tracking facts are retained'; END IF;
 SELECT * INTO submitted FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
 IF submitted.id IS NULL OR submitted.supplier_order_id IS NULL OR submitted.last_confirmed_at IS NULL OR submitted.phase<>'confirmed' OR NOT pp_tracking_actor(NEW.workspace_id,submitted.shop_id) THEN RAISE EXCEPTION 'Confirmed scoped supplier order required'; END IF;
 IF NEW.stage_rank NOT BETWEEN 0 AND 4 OR NEW.stage NOT IN('unknown','paid','in_production','label','dispatched') OR NEW.poll_status NOT IN('queued','running','idle','needs_attention') THEN RAISE EXCEPTION 'Invalid tracking state'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id OR NEW.intent_id<>OLD.intent_id OR NEW.created_at<>OLD.created_at OR NEW.stage_rank<OLD.stage_rank OR OLD.stage_rank>=4 AND (NEW.carrier IS DISTINCT FROM OLD.carrier OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number) THEN RAISE EXCEPTION 'Confirmed tracking facts cannot regress or change identity'; END IF;
 END IF;
 IF NEW.stage_rank=4 AND (NEW.carrier IS NULL OR NEW.tracking_number IS NULL OR NEW.last_confirmed_at IS NULL) THEN RAISE EXCEPTION 'Confirmed dispatch requires tracking evidence'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp_tracking_state_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_tracking_states FOR EACH ROW EXECUTE FUNCTION pp_tracking_state_guard();

CREATE FUNCTION pp_tracking_parcel_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE submitted supplier_submission_intents;item jsonb;amount integer;other_amount integer;allowed_amount integer;actor text:=NULLIF(current_setting('peppypress.supplier_order_actor',true),'');
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Parcel evidence is retained'; END IF;
 SELECT i.* INTO submitted FROM supplier_tracking_states s JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id WHERE s.id=NEW.state_id AND s.workspace_id=NEW.workspace_id;
 IF submitted.id IS NULL OR NOT pp_tracking_actor(NEW.workspace_id,submitted.shop_id) OR NEW.stage NOT IN('label','dispatched','delivered') OR NEW.source NOT IN('supplier_poll','external_confirmation') OR NEW.checked_at>pp_supplier_order_time() OR length(btrim(NEW.evidence))=0 OR jsonb_typeof(NEW.scope)<>'array' OR jsonb_array_length(NEW.scope)<1 THEN RAISE EXCEPTION 'Exact parcel evidence and current shop authority required'; END IF;
 IF TG_OP='INSERT' AND (NEW.actor_id<>actor OR NEW.revision<>1) THEN RAISE EXCEPTION 'Authenticated parcel actor required'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id OR NEW.state_id<>OLD.state_id OR NEW.reference<>OLD.reference OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 OR OLD.stage IN('dispatched','delivered') AND NEW.stage='label' OR OLD.stage='delivered' AND NEW.stage<>'delivered' THEN RAISE EXCEPTION 'Parcel history and confirmed state are retained'; END IF;
  IF EXISTS(SELECT 1 FROM etsy_dispatch_intents d WHERE d.parcel_id=OLD.id AND (d.send_started_at IS NOT NULL OR d.status='confirmed')) AND (to_jsonb(NEW)-ARRAY['stage','delivered_at','delivery_evidence','revision','updated_at'])<>(to_jsonb(OLD)-ARRAY['stage','delivered_at','delivery_evidence','revision','updated_at']) THEN RAISE EXCEPTION 'Notified parcel identity is immutable'; END IF;
 END IF;
 IF NEW.stage IN('dispatched','delivered') AND (NEW.dispatched_at IS NULL OR length(btrim(NEW.carrier))=0 OR length(btrim(NEW.tracking_number))=0) THEN RAISE EXCEPTION 'Dispatch requires exact carrier tracking and handover evidence'; END IF;
 IF NEW.stage='delivered' AND (NEW.delivered_at IS NULL OR NEW.delivery_evidence IS NULL OR NEW.delivered_at<NEW.dispatched_at OR NEW.delivered_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'Delivery requires explicit dated evidence'; END IF;
 IF length(NEW.tracking_number)>0 AND EXISTS(SELECT 1 FROM supplier_parcels p WHERE p.state_id=NEW.state_id AND p.id<>NEW.id AND p.tracking_number=NEW.tracking_number AND pp_tracking_carrier(p.carrier)=pp_tracking_carrier(NEW.carrier)) THEN RAISE EXCEPTION 'Combine the same carrier tracking into one exact parcel'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(NEW.scope))<>(SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(NEW.scope) x) THEN RAISE EXCEPTION 'Parcel line scope must be unambiguous'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.scope) LOOP
  IF jsonb_typeof(item->'quantity')<>'number' OR (item->>'quantity')!~'^[1-9][0-9]*$' OR length(item->>'quantity')>3 THEN RAISE EXCEPTION 'Positive whole parcel quantity required'; END IF;
  amount:=(item->>'quantity')::integer;
  SELECT (line->>'quantity')::integer INTO allowed_amount FROM jsonb_array_elements(submitted.snapshot->'lines') line WHERE line->>'lineId'=item->>'lineId';
  IF allowed_amount IS NULL THEN RAISE EXCEPTION 'Parcel line belongs to another supplier order'; END IF;
  SELECT COALESCE(sum((part->>'quantity')::integer),0) INTO other_amount FROM supplier_parcels p CROSS JOIN LATERAL jsonb_array_elements(p.scope) part WHERE p.state_id=NEW.state_id AND p.id<>NEW.id AND part->>'lineId'=item->>'lineId';
  IF amount+other_amount>allowed_amount THEN RAISE EXCEPTION 'Ambiguous or excessive parcel coverage'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER pp_tracking_parcel_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_parcels FOR EACH ROW EXECUTE FUNCTION pp_tracking_parcel_guard();

CREATE FUNCTION pp_tracking_dispatch_ready(p_parcel uuid,p_workspace text,p_actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM supplier_parcels p JOIN supplier_tracking_states s ON s.id=p.state_id AND s.workspace_id=p.workspace_id JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id JOIN orders o ON o.id=i.order_id AND o.workspace_id=i.workspace_id JOIN etsy_order_receipts r ON r.order_id=o.id AND r.workspace_id=o.workspace_id JOIN supplier_shop_fulfilment f ON f.shop_id=i.shop_id AND f.workspace_id=i.workspace_id
  WHERE p.id=p_parcel AND p.workspace_id=p_workspace AND p.stage IN('dispatched','delivered') AND s.stage_rank=4 AND s.last_confirmed_at>=pp_supplier_order_time()-interval '60 minutes' AND s.last_error IS NULL
   AND i.status='submitted' AND pp_tracking_dispatch_actor(i.workspace_id,i.shop_id,p_actor) AND r.is_paid AND r.canceled_at IS NULL AND r.status<>'cancelled' AND o.status<>'cancelled'
   AND f.connection_id=i.connection_id AND f.submission_route='peppypress' AND f.direct_forwarding='inactive' AND (f.routing_confirmation->>'settingsVersion')::integer=f.settings_version AND (f.routing_confirmation->>'credentialGeneration')::integer=i.connection_generation
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(i.snapshot->'lines') line WHERE (line->>'quantity')::integer<>(SELECT COALESCE(sum((part->>'quantity')::integer),0) FROM supplier_parcels allp CROSS JOIN LATERAL jsonb_array_elements(allp.scope) part WHERE allp.state_id=s.id AND allp.stage IN('dispatched','delivered') AND part->>'lineId'=line->>'lineId'))
   AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions t WHERE t.receipt_id=r.id AND NOT t.is_digital AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(i.snapshot->'lines') line WHERE line->>'lineId'=t.id::text AND (line->>'quantity')::integer=t.quantity))
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(i.snapshot->'lines') line WHERE line->'file'->>'proofVersionId' IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM buyer_proof_states ps JOIN buyer_proof_versions pv ON pv.id=ps.current_version_id AND pv.workspace_id=ps.workspace_id JOIN buyer_proof_decisions pd ON pd.version_id=pv.id AND pd.workspace_id=pv.workspace_id JOIN artwork_renders ar ON ar.id=pv.production_render_id AND ar.workspace_id=pv.workspace_id
    WHERE ps.workspace_id=i.workspace_id AND ps.line_id::text=line->>'lineId' AND NOT ps.correction_required AND pv.id::text=line->'file'->>'proofVersionId' AND pd.decision='approved' AND pd.content_hash=line->'file'->>'checksum' AND pd.production_reference=line->'file'->>'objectKey' AND ar.id::text=line->'file'->>'renderId' AND ar.output_sha256=line->'file'->>'checksum'
   ))
 );
$$;
CREATE FUNCTION pp_tracking_dispatch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text:=NULLIF(current_setting('peppypress.supplier_order_actor',true),'');submitted supplier_submission_intents;parcel supplier_parcels;receipt etsy_order_receipts;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Outbound notification history is retained'; END IF;
 SELECT * INTO parcel FROM supplier_parcels WHERE id=NEW.parcel_id AND workspace_id=NEW.workspace_id;
 SELECT i.* INTO submitted FROM supplier_tracking_states s JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id WHERE s.id=NEW.state_id AND s.workspace_id=NEW.workspace_id;
 SELECT * INTO receipt FROM etsy_order_receipts WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id;
 IF parcel.id IS NULL OR submitted.id IS NULL OR parcel.state_id<>NEW.state_id OR submitted.order_id<>NEW.order_id OR submitted.shop_id<>NEW.shop_id OR receipt.receipt_id<>NEW.receipt_id OR receipt.external_shop_id<>NEW.external_shop_id OR receipt.seller_user_id<>NEW.etsy_user_id OR NOT pp_tracking_actor(NEW.workspace_id,NEW.shop_id) THEN RAISE EXCEPTION 'Exact shop receipt parcel scope required'; END IF;
 IF NEW.status NOT IN('queued','running','confirmed','held','needs_reconciliation') THEN RAISE EXCEPTION 'Invalid dispatch intent state'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id OR NEW.parcel_id<>OLD.parcel_id OR NEW.state_id<>OLD.state_id OR NEW.order_id<>OLD.order_id OR NEW.shop_id<>OLD.shop_id OR NEW.created_at<>OLD.created_at OR OLD.status='confirmed' AND NEW.status<>'confirmed' OR OLD.etsy_shipment_id IS NOT NULL AND NEW.etsy_shipment_id IS DISTINCT FROM OLD.etsy_shipment_id THEN RAISE EXCEPTION 'Confirmed shipment notification cannot regress'; END IF;
  IF OLD.send_started_at IS NOT NULL AND (to_jsonb(NEW)-ARRAY['status','etsy_shipment_id','last_confirmed_at','last_checked_at','last_error','error_kind','lease_id','lease_expires_at','attempt_count','next_attempt_at','updated_at'])<>(to_jsonb(OLD)-ARRAY['status','etsy_shipment_id','last_confirmed_at','last_checked_at','last_error','error_kind','lease_id','lease_expires_at','attempt_count','next_attempt_at','updated_at']) THEN RAISE EXCEPTION 'Outbound fence and exact payload are immutable'; END IF;
 END IF;
 IF TG_OP='INSERT' OR TG_OP='UPDATE' AND OLD.send_started_at IS NULL AND NEW.send_started_at IS NOT NULL THEN
  IF NOT pp_tracking_dispatch_ready(NEW.parcel_id,NEW.workspace_id,NEW.requester_id) OR actor<>NEW.requester_id OR NEW.payload->>'carrier'<>parcel.carrier OR NEW.payload->>'tracking'<>parcel.tracking_number OR NEW.payload->'scope'<>parcel.scope THEN RAISE EXCEPTION 'Fresh complete supplier dispatch and explicit authority required'; END IF;
  IF NEW.read_grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.id=NEW.read_grant_id AND g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.requester_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'Original read grant is no longer valid'; END IF;
  IF NEW.dispatch_grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM shop_dispatch_grants g WHERE g.id=NEW.dispatch_grant_id AND g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.requester_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'Original dispatch grant is no longer valid'; END IF;
 END IF;
 IF NEW.status='confirmed' AND (NEW.etsy_shipment_id IS NULL OR NEW.last_confirmed_at IS NULL) THEN RAISE EXCEPTION 'Exact Etsy tracking confirmation required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp_tracking_dispatch_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_dispatch_intents FOR EACH ROW EXECUTE FUNCTION pp_tracking_dispatch_guard();

CREATE FUNCTION pp_tracking_observation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE submitted supplier_submission_intents;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Tracking observations are append only'; END IF;
 SELECT i.* INTO submitted FROM supplier_tracking_states s JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id WHERE s.id=NEW.state_id AND s.workspace_id=NEW.workspace_id;
 IF submitted.id IS NULL OR NOT pp_tracking_actor(NEW.workspace_id,submitted.shop_id) OR jsonb_typeof(NEW.data)<>'object' OR NEW.parcel_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_parcels p WHERE p.id=NEW.parcel_id AND p.state_id=NEW.state_id AND p.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'Scoped tracking observation required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.data) k WHERE k NOT IN('supplierOrderId','supplierStatus','paymentStatus','dispatch','carrier','tracking','parcelScope','delivered','regressionIgnored','trackingConflict','reason','retryScheduled','revision','reference','stage','scope','source','checkedAt','evidence','previous','dispatchIntentId','fingerprint','shipmentId','preexisting','buyerNotificationDeliveryVerified','noSecondNotification','reconciliationOnly')) THEN RAISE EXCEPTION 'Unsupported private diagnostic field'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp_tracking_observation_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_tracking_observations FOR EACH ROW EXECUTE FUNCTION pp_tracking_observation_guard();
COMMIT;
