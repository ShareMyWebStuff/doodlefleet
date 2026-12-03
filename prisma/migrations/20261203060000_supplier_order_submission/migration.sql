-- PP034 scoped supplier release and durable once-only submission intents.
BEGIN;

CREATE TABLE "supplier_fulfilment_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "action" VARCHAR(40) NOT NULL DEFAULT 'submit_orders',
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

    CONSTRAINT "supplier_fulfilment_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_submission_intents" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "provider" VARCHAR(30) NOT NULL DEFAULT 'printshrimp',
    "external_reference" VARCHAR(80) NOT NULL,
    "connection_id" UUID NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "grant_id" UUID,
    "request_key" UUID NOT NULL,
    "review_fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'queued',
    "phase" VARCHAR(30) NOT NULL DEFAULT 'preflight',
    "send_started_at" TIMESTAMPTZ(6),
    "supplier_order_id" VARCHAR(100),
    "supplier_status" VARCHAR(100),
    "payment_status" VARCHAR(20) NOT NULL DEFAULT 'unknown',
    "last_confirmed_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(50),
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_submission_intents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_submission_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "event" VARCHAR(50) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_submission_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_submission_files" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "render_id" UUID NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "content_type" VARCHAR(80) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_submission_files_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_fulfilment_grants_access_idx" ON "supplier_fulfilment_grants"("workspace_id", "shop_id", "user_id", "expires_at");

CREATE UNIQUE INDEX "supplier_fulfilment_grants_scope_key" ON "supplier_fulfilment_grants"("id", "workspace_id");

CREATE UNIQUE INDEX "supplier_fulfilment_grants_request_key" ON "supplier_fulfilment_grants"("workspace_id", "request_key");

CREATE UNIQUE INDEX "supplier_submission_intents_order_id_key" ON "supplier_submission_intents"("order_id");

CREATE UNIQUE INDEX "supplier_submission_intents_external_reference_key" ON "supplier_submission_intents"("external_reference");

CREATE INDEX "supplier_submission_intents_queue_idx" ON "supplier_submission_intents"("status", "next_attempt_at");

CREATE UNIQUE INDEX "supplier_submission_intents_scope_key" ON "supplier_submission_intents"("id", "workspace_id");

CREATE UNIQUE INDEX "supplier_submission_intents_order_scope_key" ON "supplier_submission_intents"("order_id", "workspace_id");

CREATE UNIQUE INDEX "supplier_submission_intents_request_key" ON "supplier_submission_intents"("workspace_id", "request_key");

CREATE UNIQUE INDEX "supplier_submission_intents_supplier_key" ON "supplier_submission_intents"("connection_id", "supplier_order_id");

CREATE UNIQUE INDEX "supplier_submission_events_sequence_key" ON "supplier_submission_events"("sequence");

CREATE INDEX "supplier_submission_events_history_idx" ON "supplier_submission_events"("intent_id", "sequence");

CREATE UNIQUE INDEX "supplier_submission_files_token_hash_key" ON "supplier_submission_files"("token_hash");

CREATE UNIQUE INDEX "supplier_submission_files_line_key" ON "supplier_submission_files"("intent_id", "line_id");

ALTER TABLE "supplier_fulfilment_grants" ADD CONSTRAINT "supplier_fulfilment_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_fulfilment_grants" ADD CONSTRAINT "supplier_fulfilment_grants_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_intents" ADD CONSTRAINT "supplier_submission_intents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_intents" ADD CONSTRAINT "supplier_submission_intents_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_intents" ADD CONSTRAINT "supplier_submission_intents_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_intents" ADD CONSTRAINT "supplier_submission_intents_grant_id_workspace_id_fkey" FOREIGN KEY ("grant_id", "workspace_id") REFERENCES "supplier_fulfilment_grants"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_events" ADD CONSTRAINT "supplier_submission_events_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_files" ADD CONSTRAINT "supplier_submission_files_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_files" ADD CONSTRAINT "supplier_submission_files_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "supplier_submission_files" ADD CONSTRAINT "supplier_submission_files_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


CREATE UNIQUE INDEX supplier_fulfilment_grants_one_current_key ON supplier_fulfilment_grants(workspace_id,shop_id,user_id) WHERE revoked_at IS NULL;

CREATE FUNCTION pp_supplier_order_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT COALESCE(NULLIF(current_setting('peppypress.supplier_order_now',true),''),CURRENT_TIMESTAMP::text)::timestamptz;
$$;
CREATE FUNCTION pp_supplier_order_authorised(workspace_value text,shop_value text,actor_value text DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT current_setting('peppypress.supplier_order_workspace',true)=workspace_value
 AND (actor_value IS NULL OR actor_value=current_setting('peppypress.supplier_order_actor',true))
 AND EXISTS(SELECT 1 FROM shops s WHERE s.id=shop_value AND s.workspace_id=workspace_value)
 AND (pp_etsy_import_owner(workspace_value,current_setting('peppypress.supplier_order_actor',true)) OR EXISTS(
 SELECT 1 FROM supplier_fulfilment_grants g JOIN "user" u ON u.id=g.user_id JOIN workspace_memberships m ON m.workspace_id=g.workspace_id AND m.user_id=u.id
 WHERE g.workspace_id=workspace_value AND g.shop_id=shop_value AND g.user_id=current_setting('peppypress.supplier_order_actor',true) AND g.action='submit_orders' AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()
 AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN ('seller','admin') AND m.role='operator'));
$$;
ALTER TABLE supplier_fulfilment_grants ADD CONSTRAINT supplier_fulfilment_grants_values_check CHECK(action='submit_orders' AND expires_at>created_at AND length(trim(reason))>0 AND (revoked_at IS NULL)=(revoked_by_id IS NULL) AND (revoked_at IS NULL)=(revoked_by_name IS NULL) AND (revoked_at IS NULL)=(revoke_reason IS NULL));
ALTER TABLE supplier_submission_intents ADD CONSTRAINT supplier_submission_intents_values_check CHECK(provider='printshrimp' AND external_reference ~ '^PP-[a-f0-9-]{36}$' AND connection_generation>0 AND review_fingerprint ~ '^[a-f0-9]{64}$' AND snapshot_hash ~ '^[a-f0-9]{64}$' AND jsonb_typeof(snapshot)='object' AND status IN ('queued','running','submitted','needs_reconciliation','held','failed') AND phase IN ('preflight','sending','reconciling','confirmed') AND payment_status IN ('unknown','unpaid','paid') AND attempt_count>=0 AND ((status='running')=(lease_id IS NOT NULL)) AND ((status='running')=(lease_expires_at IS NOT NULL)) AND (status<>'submitted' OR supplier_order_id IS NOT NULL AND last_confirmed_at IS NOT NULL AND send_started_at IS NOT NULL) AND (supplier_order_id IS NULL OR send_started_at IS NOT NULL));
ALTER TABLE supplier_submission_events ADD CONSTRAINT supplier_submission_events_values_check CHECK(event IN ('queued','review_confirmed','reconciliation_requested','supplier_confirmed','needs_reconciliation','held','worker_claimed','send_started') AND jsonb_typeof(data)='object');
ALTER TABLE supplier_submission_files ADD CONSTRAINT supplier_submission_files_values_check CHECK(checksum ~ '^[a-f0-9]{64}$' AND token_hash ~ '^[a-f0-9]{64}$' AND content_type IN ('image/png','image/jpeg') AND byte_size BETWEEN 1 AND 50000000 AND width>0 AND height>0 AND expires_at>created_at);

CREATE FUNCTION pp_supplier_fulfilment_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Fulfilment authority history is retained'; END IF;
 IF NOT COALESCE(pp_etsy_import_owner(NEW.workspace_id,current_setting('peppypress.supplier_order_actor',true)),false) OR current_setting('peppypress.supplier_order_workspace',true) IS DISTINCT FROM NEW.workspace_id THEN RAISE EXCEPTION 'Only the verified owner manages exact shop fulfilment grants'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) OR NEW.revoked_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "user" u JOIN workspace_memberships m ON m.user_id=u.id AND m.workspace_id=NEW.workspace_id WHERE u.id=NEW.user_id AND m.role='operator' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN ('seller','admin')) THEN RAISE EXCEPTION 'An explicit grant names a currently verified active Operator'; END IF;
 ELSE
  IF (NEW.id,NEW.workspace_id,NEW.shop_id,NEW.user_id,NEW.action,NEW.expires_at,NEW.reason,NEW.granted_by_id,NEW.granted_by_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.user_id,OLD.action,OLD.expires_at,OLD.reason,OLD.granted_by_id,OLD.granted_by_name,OLD.request_key,OLD.created_at) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) THEN RAISE EXCEPTION 'Grant scope and issuance are immutable; revocation is recorded once'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_fulfilment_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fulfilment_grants FOR EACH ROW EXECUTE FUNCTION pp_supplier_fulfilment_grant_guard();

CREATE FUNCTION pp_supplier_submission_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;
DECLARE purchased etsy_order_transactions%ROWTYPE;
DECLARE copies bigint:=0;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier intent history is retained'; END IF;
 IF NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,NEW.shop_id),false) OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.workspace_id=NEW.workspace_id AND o.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Supplier intents are scoped to this authorised shop and order'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.order_id,NEW.shop_id,NEW.provider,NEW.external_reference,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.order_id,OLD.shop_id,OLD.provider,OLD.external_reference,OLD.request_key,OLD.created_at) OR OLD.send_started_at IS NOT NULL AND (NEW.send_started_at,NEW.connection_id,NEW.connection_generation,NEW.requester_id,NEW.requester_name,NEW.grant_id,NEW.review_fingerprint,NEW.snapshot,NEW.snapshot_hash) IS DISTINCT FROM (OLD.send_started_at,OLD.connection_id,OLD.connection_generation,OLD.requester_id,OLD.requester_name,OLD.grant_id,OLD.review_fingerprint,OLD.snapshot,OLD.snapshot_hash) OR OLD.supplier_order_id IS NOT NULL AND NEW.supplier_order_id IS DISTINCT FROM OLD.supplier_order_id THEN RAISE EXCEPTION 'One stable supplier reference and sent payload cannot be replaced or sent again'; END IF;
 ELSE
  IF NEW.status<>'queued' OR NEW.send_started_at IS NOT NULL OR NEW.supplier_order_id IS NOT NULL OR NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) THEN RAISE EXCEPTION 'A new intent is queued before any supplier operation'; END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.snapshot IS DISTINCT FROM OLD.snapshot OR (NEW.send_started_at IS NOT NULL AND OLD.send_started_at IS NULL) THEN
  IF NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) OR NOT EXISTS(SELECT 1 FROM supplier_account_connections c JOIN supplier_shop_fulfilment f ON f.connection_id=c.id AND f.workspace_id=c.workspace_id WHERE c.id=NEW.connection_id AND c.workspace_id=NEW.workspace_id AND c.generation=NEW.connection_generation AND f.shop_id=NEW.shop_id) OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts r JOIN orders o ON o.id=r.order_id AND o.workspace_id=r.workspace_id WHERE r.order_id=NEW.order_id AND r.workspace_id=NEW.workspace_id AND r.is_paid AND NOT r.is_shipped AND o.status NOT IN ('cancelled','unpaid','refunded','partially_refunded')) THEN RAISE EXCEPTION 'Only a still-open paid receipt and its pinned connection may begin submission'; END IF;
  IF NEW.grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.id=NEW.grant_id AND g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.requester_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'The original named shop grant must still be current'; END IF;
  IF jsonb_typeof(NEW.snapshot->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.snapshot->'lines')<1 OR NEW.snapshot->>'orderId' IS DISTINCT FROM NEW.order_id OR NEW.snapshot->>'shopId' IS DISTINCT FROM NEW.shop_id OR NEW.snapshot->>'connectionId' IS DISTINCT FROM NEW.connection_id::text THEN RAISE EXCEPTION 'An intent pins its exact physical order lines and connection'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(NEW.snapshot->'lines'))<>(SELECT count(DISTINCT value->>'lineId') FROM jsonb_array_elements(NEW.snapshot->'lines')) OR jsonb_array_length(NEW.snapshot->'lines')<>(SELECT count(*) FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE r.order_id=NEW.order_id AND t.workspace_id=NEW.workspace_id AND NOT t.is_digital) THEN RAISE EXCEPTION 'Every physical transaction appears once; digital downloads are excluded'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.snapshot->'lines') LOOP
   SELECT t.* INTO purchased FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=(item->>'lineId')::uuid AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id AND NOT t.is_digital;
   IF purchased.id IS NULL OR purchased.quantity<1 OR purchased.quantity<>(item->>'quantity')::integer OR purchased.variant_id::text IS DISTINCT FROM item->>'variantId' OR NOT EXISTS(SELECT 1 FROM artwork_renders a WHERE a.id=(item->'file'->>'renderId')::uuid AND a.workspace_id=NEW.workspace_id AND a.status='completed' AND a.output_key=item->'file'->>'objectKey' AND a.output_sha256=item->'file'->>'checksum' AND a.output_byte_size=(item->'file'->>'byteSize')::integer AND a.output_byte_size<=50000000) THEN RAISE EXCEPTION 'The exact quantity, variant and completed approved file are pinned'; END IF;
   copies:=copies+purchased.quantity;
  END LOOP;
  IF copies>50 THEN RAISE EXCEPTION 'PrintShrimp accepts at most fifty individual prints'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_submission_intent_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_submission_intents FOR EACH ROW EXECUTE FUNCTION pp_supplier_submission_intent_guard();

CREATE FUNCTION pp_supplier_submission_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent supplier_submission_intents%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Supplier submission observations are append-only'; END IF;
 SELECT * INTO parent FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
 IF parent.id IS NULL OR NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,parent.shop_id,NEW.actor_id),false) OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.data) k WHERE k NOT IN ('externalReference','reviewFingerprint','snapshotHash','physicalCopies','supplierOrderId','supplierStatus','paymentStatus','etsyDispatchChanged','reason','sendStarted','attempt','reconciliationOnly','previousSnapshotHash','previousFileHashes','fileHashes','noSecondCreate','contentsVerified')) THEN RAISE EXCEPTION 'Supplier history records scoped actors and non-sensitive outcomes only'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_submission_event_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_submission_events FOR EACH ROW EXECUTE FUNCTION pp_supplier_submission_event_guard();

CREATE FUNCTION pp_supplier_submission_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent supplier_submission_intents%ROWTYPE;
DECLARE saved jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier file evidence is retained'; END IF;
 SELECT * INTO parent FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
 SELECT value->'file' INTO saved FROM jsonb_array_elements(parent.snapshot->'lines') WHERE value->>'lineId'=NEW.line_id::text;
 IF parent.id IS NULL OR parent.send_started_at IS NOT NULL OR NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,parent.shop_id),false) OR saved IS NULL OR saved->>'renderId' IS DISTINCT FROM NEW.render_id::text OR saved->>'objectKey' IS DISTINCT FROM NEW.object_key OR saved->>'checksum' IS DISTINCT FROM NEW.checksum OR saved->>'contentType' IS DISTINCT FROM NEW.content_type OR (saved->>'byteSize')::integer IS DISTINCT FROM NEW.byte_size OR (saved->>'width')::integer IS DISTINCT FROM NEW.width OR (saved->>'height')::integer IS DISTINCT FROM NEW.height OR NEW.expires_at<=pp_supplier_order_time() OR NEW.expires_at>pp_supplier_order_time()+interval '24 hours' THEN RAISE EXCEPTION 'A time-limited file capability pins approved bytes before the sole supplier send'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.intent_id,NEW.line_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.intent_id,OLD.line_id,OLD.created_at) THEN RAISE EXCEPTION 'Only an unsent capability may be renewed; file identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_submission_file_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_submission_files FOR EACH ROW EXECUTE FUNCTION pp_supplier_submission_file_guard();

COMMIT;
