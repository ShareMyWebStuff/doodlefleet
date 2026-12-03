-- PP031 additive authorised Etsy receipt reconciliation and stable transaction identities.
BEGIN;

CREATE TABLE "etsy_receipt_cursors" (
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "etsy_user_id" VARCHAR(80) NOT NULL,
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "active_job_id" UUID,
    "covered_through" TIMESTAMPTZ(6),
    "last_successful_reconciliation" TIMESTAMPTZ(6),
    "next_check_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retry_after" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_receipt_cursors_pkey" PRIMARY KEY ("shop_id")
);

CREATE TABLE "etsy_receipt_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "mode" VARCHAR(16) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "receipt_id" VARCHAR(80),
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "etsy_user_id" VARCHAR(80) NOT NULL,
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "phase" VARCHAR(24) NOT NULL DEFAULT 'ingesting',
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "window_end" TIMESTAMPTZ(6) NOT NULL,
    "scan_epoch" INTEGER NOT NULL DEFAULT 1,
    "next_offset" INTEGER NOT NULL DEFAULT 0,
    "expected_count" INTEGER,
    "page_count" INTEGER NOT NULL DEFAULT 0,
    "processed_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_unpaid_count" INTEGER NOT NULL DEFAULT 0,
    "restart_count" INTEGER NOT NULL DEFAULT 0,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_attempt" INTEGER NOT NULL DEFAULT 0,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(40),
    "unavailable_receipt_id" VARCHAR(80),
    "request_key" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "etsy_receipt_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "etsy_receipt_pages" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "scan_epoch" INTEGER NOT NULL,
    "phase" VARCHAR(24) NOT NULL,
    "offset" INTEGER NOT NULL,
    "provider_count" INTEGER NOT NULL,
    "next_offset" INTEGER,
    "entries" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "committed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_receipt_pages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "etsy_order_receipts" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "receipt_id" VARCHAR(80) NOT NULL,
    "seller_user_id" VARCHAR(80) NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(30) NOT NULL,
    "etsy_status" VARCHAR(100) NOT NULL,
    "is_paid" BOOLEAN NOT NULL,
    "is_shipped" BOOLEAN NOT NULL,
    "country_iso" VARCHAR(2),
    "totals" JSONB NOT NULL,
    "refunds" JSONB NOT NULL,
    "original_snapshot" JSONB NOT NULL,
    "current_snapshot" JSONB NOT NULL,
    "source_hash" VARCHAR(64) NOT NULL,
    "canceled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_order_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "etsy_order_transactions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "receipt_id" UUID NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "transaction_id" VARCHAR(80) NOT NULL,
    "external_listing_id" VARCHAR(80),
    "external_variation_id" VARCHAR(80),
    "sku" VARCHAR(256),
    "title" VARCHAR(2000) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "price" JSONB NOT NULL,
    "shipping_cost" JSONB,
    "is_digital" BOOLEAN NOT NULL,
    "variations" JSONB NOT NULL,
    "product_data" JSONB NOT NULL,
    "original_snapshot" JSONB NOT NULL,
    "current_snapshot" JSONB NOT NULL,
    "source_hash" VARCHAR(64) NOT NULL,
    "mapping_status" VARCHAR(30) NOT NULL,
    "mapping_reason" VARCHAR(1000),
    "listing_id" TEXT,
    "product_id" UUID,
    "variant_id" UUID,
    "artwork_id" TEXT,
    "artwork_version_id" UUID,
    "mapping_snapshot" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_order_transactions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "etsy_receipt_observations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "receipt_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "source_hash" VARCHAR(64) NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "data" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_receipt_observations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "etsy_receipt_cursors_active_job_id_key" ON "etsy_receipt_cursors"("active_job_id");

CREATE INDEX "etsy_receipt_cursors_due_idx" ON "etsy_receipt_cursors"("next_check_at");

CREATE UNIQUE INDEX "etsy_receipt_cursors_shop_scope_key" ON "etsy_receipt_cursors"("shop_id", "workspace_id");

CREATE UNIQUE INDEX "etsy_receipt_cursors_external_shop_key" ON "etsy_receipt_cursors"("workspace_id", "external_shop_id");

CREATE INDEX "etsy_receipt_jobs_claim_idx" ON "etsy_receipt_jobs"("status", "next_attempt_at", "created_at");

CREATE INDEX "etsy_receipt_jobs_shop_mode_idx" ON "etsy_receipt_jobs"("shop_id", "mode", "status");

CREATE UNIQUE INDEX "etsy_receipt_jobs_scope_key" ON "etsy_receipt_jobs"("id", "workspace_id");

CREATE UNIQUE INDEX "etsy_receipt_jobs_request_key" ON "etsy_receipt_jobs"("workspace_id", "request_key");

CREATE INDEX "etsy_receipt_pages_pass_idx" ON "etsy_receipt_pages"("job_id", "scan_epoch", "phase");

CREATE UNIQUE INDEX "etsy_receipt_pages_checkpoint_key" ON "etsy_receipt_pages"("job_id", "scan_epoch", "phase", "offset");

CREATE UNIQUE INDEX "etsy_order_receipts_order_id_key" ON "etsy_order_receipts"("order_id");

CREATE INDEX "etsy_order_receipts_shop_purchase_idx" ON "etsy_order_receipts"("workspace_id", "shop_id", "purchase_at");

CREATE UNIQUE INDEX "etsy_order_receipts_scope_key" ON "etsy_order_receipts"("id", "workspace_id");

CREATE UNIQUE INDEX "etsy_order_receipts_external_key" ON "etsy_order_receipts"("workspace_id", "external_shop_id", "receipt_id");

CREATE INDEX "etsy_order_transactions_receipt_idx" ON "etsy_order_transactions"("receipt_id");

CREATE UNIQUE INDEX "etsy_order_transactions_external_key" ON "etsy_order_transactions"("workspace_id", "external_shop_id", "transaction_id");

CREATE INDEX "etsy_receipt_observations_history_idx" ON "etsy_receipt_observations"("receipt_id", "created_at");

CREATE UNIQUE INDEX "etsy_receipt_observations_version_key" ON "etsy_receipt_observations"("receipt_id", "source_hash");

ALTER TABLE "etsy_receipt_cursors" ADD CONSTRAINT "etsy_receipt_cursors_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_receipt_cursors" ADD CONSTRAINT "etsy_receipt_cursors_active_job_id_fkey" FOREIGN KEY ("active_job_id") REFERENCES "etsy_receipt_jobs"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_receipt_jobs" ADD CONSTRAINT "etsy_receipt_jobs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "etsy_receipt_cursors"("shop_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_receipt_pages" ADD CONSTRAINT "etsy_receipt_pages_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_receipt_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_receipts" ADD CONSTRAINT "etsy_order_receipts_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "etsy_receipt_cursors"("shop_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_receipts" ADD CONSTRAINT "etsy_order_receipts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_transactions" ADD CONSTRAINT "etsy_order_transactions_receipt_id_workspace_id_fkey" FOREIGN KEY ("receipt_id", "workspace_id") REFERENCES "etsy_order_receipts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_transactions" ADD CONSTRAINT "etsy_order_transactions_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_transactions" ADD CONSTRAINT "etsy_order_transactions_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_transactions" ADD CONSTRAINT "etsy_order_transactions_artwork_id_workspace_id_fkey" FOREIGN KEY ("artwork_id", "workspace_id") REFERENCES "artworks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_order_transactions" ADD CONSTRAINT "etsy_order_transactions_artwork_version_id_artwork_id_work_fkey" FOREIGN KEY ("artwork_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_receipt_observations" ADD CONSTRAINT "etsy_receipt_observations_receipt_id_workspace_id_fkey" FOREIGN KEY ("receipt_id", "workspace_id") REFERENCES "etsy_order_receipts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "etsy_receipt_observations" ADD CONSTRAINT "etsy_receipt_observations_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_receipt_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Keep existing manual/test lifecycle values and add provider-owned receipt states.
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK(status IN ('pending','fulfilled','cancelled','local_test','paid','unpaid','refunded','partially_refunded'));

CREATE FUNCTION pp_receipt_active(workspace_value text, shop_value text, job_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(
    SELECT 1 FROM etsy_receipt_jobs j
    JOIN etsy_receipt_cursors c ON c.shop_id=j.shop_id AND c.workspace_id=j.workspace_id
    JOIN etsy_shop_connections e ON e.shop_id=j.shop_id AND e.workspace_id=j.workspace_id
    WHERE j.id::text=job_value AND j.workspace_id=workspace_value AND j.shop_id=shop_value
      AND j.status='running' AND j.lease_id IS NOT NULL AND j.lease_expires_at IS NOT NULL AND c.active_job_id=j.id
      AND c.external_shop_id=j.external_shop_id AND c.etsy_user_id=j.etsy_user_id
      AND e.status='connected' AND e.verified_shop_id=j.external_shop_id AND e.etsy_user_id=j.etsy_user_id
      AND e.connection_id=j.connection_id AND e.generation=j.connection_generation
      AND pp_etsy_import_owner(j.workspace_id,j.requester_id)
  );
$$;

ALTER TABLE etsy_receipt_cursors ADD CONSTRAINT etsy_receipt_cursors_values_check CHECK(external_shop_id ~ '^[1-9][0-9]{0,18}$' AND etsy_user_id ~ '^[1-9][0-9]{0,18}$' AND connection_generation>=0);
ALTER TABLE etsy_receipt_jobs ADD CONSTRAINT etsy_receipt_jobs_values_check CHECK(
  mode IN ('window','receipt') AND source IN ('manual','scheduled','refresh')
  AND status IN ('queued','running','completed','failed','needs_attention')
  AND phase IN ('ingesting','verifying','verified','completed')
  AND ((mode='window' AND receipt_id IS NULL) OR (mode='receipt' AND receipt_id ~ '^[1-9][0-9]{0,18}$'))
  AND window_start>=to_timestamp(946684800) AND window_end>=window_start
  AND scan_epoch>0 AND next_offset>=0 AND page_count>=0 AND processed_count>=0 AND skipped_unpaid_count>=0
  AND restart_count>=0 AND attempt_count>=0 AND retry_attempt>=0 AND (expected_count IS NULL OR expected_count>=0)
  AND (status<>'running' OR (lease_id IS NOT NULL AND lease_expires_at IS NOT NULL))
  AND (status<>'completed' OR (completed_at IS NOT NULL AND phase='completed'))
);
ALTER TABLE etsy_receipt_pages ADD CONSTRAINT etsy_receipt_pages_values_check CHECK(scan_epoch>0 AND phase IN ('ingesting','verifying') AND "offset">=0 AND provider_count>=0 AND (next_offset IS NULL OR next_offset>"offset") AND jsonb_typeof(entries)='array' AND fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE etsy_order_receipts ADD CONSTRAINT etsy_order_receipts_values_check CHECK(receipt_id ~ '^[1-9][0-9]{0,18}$' AND external_shop_id ~ '^[1-9][0-9]{0,18}$' AND status IN ('paid','unpaid','cancelled','refunded','partially_refunded') AND jsonb_typeof(totals)='object' AND jsonb_typeof(refunds)='array' AND jsonb_typeof(original_snapshot)='object' AND jsonb_typeof(current_snapshot)='object' AND source_hash ~ '^[a-f0-9]{64}$' AND (status<>'cancelled' OR canceled_at IS NOT NULL));
ALTER TABLE etsy_order_transactions ADD CONSTRAINT etsy_order_transactions_values_check CHECK(transaction_id ~ '^[1-9][0-9]{0,18}$' AND quantity>=0 AND mapping_status IN ('matched','unmatched','needs_review') AND jsonb_typeof(price)='object' AND jsonb_typeof(variations)='array' AND jsonb_typeof(product_data)='array' AND jsonb_typeof(original_snapshot)='object' AND jsonb_typeof(current_snapshot)='object' AND source_hash ~ '^[a-f0-9]{64}$' AND (variant_id IS NULL OR product_id IS NOT NULL) AND (artwork_version_id IS NULL OR artwork_id IS NOT NULL) AND (mapping_status<>'matched' OR (quantity>0 AND product_id IS NOT NULL AND variant_id IS NOT NULL AND artwork_id IS NOT NULL AND jsonb_typeof(mapping_snapshot)='object')));

CREATE FUNCTION pp_receipt_cursor_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Receipt reconciliation cursors and history are retained'; END IF;
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS(SELECT 1 FROM etsy_shop_connections e WHERE e.shop_id=NEW.shop_id AND e.workspace_id=NEW.workspace_id AND e.verified_shop_id=NEW.external_shop_id AND e.etsy_user_id=NEW.etsy_user_id AND e.connection_id=NEW.connection_id AND e.generation=NEW.connection_generation AND e.status='connected') OR NEW.covered_through IS NOT NULL OR NEW.last_successful_reconciliation IS NOT NULL THEN RAISE EXCEPTION 'A receipt cursor starts at its authorised shop without invented reconciliation success'; END IF;
  ELSE
    IF (NEW.shop_id,NEW.workspace_id,NEW.external_shop_id,NEW.etsy_user_id,NEW.created_at) IS DISTINCT FROM (OLD.shop_id,OLD.workspace_id,OLD.external_shop_id,OLD.etsy_user_id,OLD.created_at) OR (OLD.covered_through IS NOT NULL AND (NEW.covered_through IS NULL OR NEW.covered_through<OLD.covered_through)) OR (OLD.last_successful_reconciliation IS NOT NULL AND (NEW.last_successful_reconciliation IS NULL OR NEW.last_successful_reconciliation<OLD.last_successful_reconciliation)) THEN RAISE EXCEPTION 'Receipt cursor identity and successful progress cannot move backwards'; END IF;
    IF (NEW.covered_through,NEW.last_successful_reconciliation) IS DISTINCT FROM (OLD.covered_through,OLD.last_successful_reconciliation) AND NOT EXISTS(SELECT 1 FROM etsy_receipt_jobs j WHERE j.id=OLD.active_job_id AND j.shop_id=NEW.shop_id AND j.workspace_id=NEW.workspace_id AND j.mode='window' AND j.status='completed' AND j.phase='completed' AND j.completed_at=NEW.last_successful_reconciliation AND j.window_end<=NEW.covered_through AND pp_etsy_import_owner(j.workspace_id,j.requester_id)) THEN RAISE EXCEPTION 'Only a complete verified receipt window advances successful reconciliation'; END IF;
  END IF;
  IF NEW.active_job_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_receipt_jobs j WHERE j.id=NEW.active_job_id AND j.workspace_id=NEW.workspace_id AND j.shop_id=NEW.shop_id AND j.status='running' AND j.lease_id IS NOT NULL) THEN RAISE EXCEPTION 'The active receipt job belongs to this exact shop and claim'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_cursors_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_receipt_cursors FOR EACH ROW EXECUTE FUNCTION pp_receipt_cursor_guard();

CREATE FUNCTION pp_receipt_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Receipt reconciliation jobs are retained'; END IF;
  IF NOT EXISTS(SELECT 1 FROM etsy_receipt_cursors c WHERE c.shop_id=NEW.shop_id AND c.workspace_id=NEW.workspace_id AND c.external_shop_id=NEW.external_shop_id AND c.etsy_user_id=NEW.etsy_user_id) THEN RAISE EXCEPTION 'A receipt job is bound to its original verified shop and seller'; END IF;
  IF TG_OP='INSERT' THEN
    IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.requester_id) OR NEW.status<>'queued' OR NEW.completed_at IS NOT NULL THEN RAISE EXCEPTION 'Only the current verified owner queues receipt reads'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.shop_id,NEW.mode,NEW.source,NEW.receipt_id,NEW.external_shop_id,NEW.external_shop_name,NEW.etsy_user_id,NEW.window_start,NEW.window_end,NEW.request_key,NEW.requester_id,NEW.requester_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.mode,OLD.source,OLD.receipt_id,OLD.external_shop_id,OLD.external_shop_name,OLD.etsy_user_id,OLD.window_start,OLD.window_end,OLD.request_key,OLD.requester_id,OLD.requester_name,OLD.created_at) THEN RAISE EXCEPTION 'Receipt job requests and scan windows are immutable'; END IF;
    IF OLD.status='completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed receipt reconciliations are retained'; END IF;
    IF NEW.status='completed' AND (OLD.status<>'running' OR OLD.phase<>'verified') THEN RAISE EXCEPTION 'A receipt job completes only after its verified read session'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_jobs_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_receipt_jobs FOR EACH ROW EXECUTE FUNCTION pp_receipt_job_guard();

CREATE FUNCTION pp_receipt_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owned etsy_order_receipts%ROWTYPE;
DECLARE source_job text:=current_setting('peppypress.receipt_job',true);
BEGIN
  IF TG_OP<>'INSERT' THEN
    SELECT * INTO owned FROM etsy_order_receipts WHERE order_id=OLD.id;
    IF owned.id IS NOT NULL THEN
      IF TG_OP='DELETE' OR NOT pp_receipt_active(owned.workspace_id,owned.shop_id,source_job) THEN RAISE EXCEPTION 'Imported Etsy orders are read-only outside reconciliation'; END IF;
      IF (NEW.id,NEW.workspace_id,NEW.owner_id,NEW.shop_id,NEW.reference,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.owner_id,OLD.shop_id,OLD.reference,OLD.created_at) OR NEW.status<>owned.status THEN RAISE EXCEPTION 'Imported Etsy orders are read-only outside reconciliation'; END IF;
    END IF;
  ELSIF source_job IS NOT NULL AND source_job<>'' THEN
    IF NOT pp_receipt_active(NEW.workspace_id,NEW.shop_id,source_job) OR NOT EXISTS(SELECT 1 FROM etsy_receipt_jobs j WHERE j.id::text=source_job AND j.requester_id=NEW.owner_id) THEN RAISE EXCEPTION 'Imported Etsy orders are read-only outside reconciliation'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_owned_order_guard BEFORE INSERT OR UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION pp_receipt_order_guard();

CREATE FUNCTION pp_order_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_job text:=current_setting('peppypress.receipt_job',true);
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Canonical Etsy receipts and transaction evidence are retained'; END IF;
  IF NOT pp_receipt_active(NEW.workspace_id,NEW.shop_id,source_job) OR NOT EXISTS(SELECT 1 FROM etsy_receipt_jobs j JOIN orders o ON o.id=NEW.order_id WHERE j.id::text=source_job AND j.workspace_id=NEW.workspace_id AND j.shop_id=NEW.shop_id AND j.external_shop_id=NEW.external_shop_id AND j.etsy_user_id=NEW.seller_user_id AND o.workspace_id=NEW.workspace_id AND o.shop_id=NEW.shop_id AND o.owner_id=j.requester_id) THEN RAISE EXCEPTION 'A canonical receipt requires this exact authorised worker and order'; END IF;
  IF NEW.original_snapshot->>'receiptId' IS DISTINCT FROM NEW.receipt_id OR NEW.original_snapshot->>'shopId' IS DISTINCT FROM NEW.external_shop_id OR NEW.original_snapshot->>'sellerUserId' IS DISTINCT FROM NEW.seller_user_id OR NEW.current_snapshot->>'receiptId' IS DISTINCT FROM NEW.receipt_id THEN RAISE EXCEPTION 'Original receipt identities must match their retained evidence'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.original_snapshot IS DISTINCT FROM NEW.current_snapshot THEN RAISE EXCEPTION 'The first receipt observation is retained exactly'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.shop_id,NEW.order_id,NEW.external_shop_id,NEW.receipt_id,NEW.seller_user_id,NEW.purchase_at,NEW.original_snapshot,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.order_id,OLD.external_shop_id,OLD.receipt_id,OLD.seller_user_id,OLD.purchase_at,OLD.original_snapshot,OLD.created_at) OR NEW.source_updated_at<OLD.source_updated_at OR OLD.status='cancelled' AND NEW.status<>'cancelled' OR OLD.canceled_at IS NOT NULL AND NEW.canceled_at IS DISTINCT FROM OLD.canceled_at THEN RAISE EXCEPTION 'Original receipt evidence is immutable and cancellation cannot be reopened'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_order_receipts_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_order_receipts FOR EACH ROW EXECUTE FUNCTION pp_order_receipt_guard();

CREATE FUNCTION pp_receipt_transaction_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent etsy_order_receipts%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Etsy purchase lines and original identifiers are retained'; END IF;
  SELECT * INTO parent FROM etsy_order_receipts WHERE id=NEW.receipt_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR parent.external_shop_id<>NEW.external_shop_id OR NOT pp_receipt_active(NEW.workspace_id,parent.shop_id,current_setting('peppypress.receipt_job',true)) OR NEW.original_snapshot->>'transactionId' IS DISTINCT FROM NEW.transaction_id OR NEW.original_snapshot->>'receiptId' IS DISTINCT FROM parent.receipt_id THEN RAISE EXCEPTION 'A transaction belongs to its exact receipt and authorised shop'; END IF;
  IF NEW.listing_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.id=NEW.listing_id AND l.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'A receipt line cannot reference another workspace listing'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.original_snapshot IS DISTINCT FROM NEW.current_snapshot THEN RAISE EXCEPTION 'Original transaction wording and quantities are retained'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.receipt_id,NEW.external_shop_id,NEW.transaction_id,NEW.purchase_at,NEW.original_snapshot,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.receipt_id,OLD.external_shop_id,OLD.transaction_id,OLD.purchase_at,OLD.original_snapshot,OLD.created_at) THEN RAISE EXCEPTION 'Original transaction identity and purchase evidence are immutable'; END IF;
    IF OLD.mapping_snapshot IS NOT NULL AND OLD.mapping_snapshot<>'null'::jsonb AND (NEW.mapping_snapshot,NEW.product_id,NEW.variant_id,NEW.artwork_id,NEW.artwork_version_id) IS DISTINCT FROM (OLD.mapping_snapshot,OLD.product_id,OLD.variant_id,OLD.artwork_id,OLD.artwork_version_id) THEN RAISE EXCEPTION 'An original purchase mapping cannot be replaced by later catalogue changes'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_order_transactions_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_order_transactions FOR EACH ROW EXECUTE FUNCTION pp_receipt_transaction_guard();

CREATE FUNCTION pp_receipt_observation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Receipt observations are append-only'; END IF;
  IF NOT EXISTS(SELECT 1 FROM etsy_order_receipts r JOIN etsy_receipt_jobs j ON j.id=NEW.job_id AND j.workspace_id=r.workspace_id WHERE r.id=NEW.receipt_id AND r.workspace_id=NEW.workspace_id AND r.shop_id=j.shop_id AND r.external_shop_id=j.external_shop_id AND r.seller_user_id=j.etsy_user_id AND NEW.actor_id=j.requester_id AND NEW.actor_name=j.requester_name AND NEW.data->'receipt'->>'receiptId'=r.receipt_id AND pp_receipt_active(NEW.workspace_id,r.shop_id,j.id::text)) THEN RAISE EXCEPTION 'Receipt history retains the exact authorised source and actor'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_observations_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_receipt_observations FOR EACH ROW EXECUTE FUNCTION pp_receipt_observation_guard();

CREATE FUNCTION pp_receipt_page_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE job etsy_receipt_jobs%ROWTYPE;
DECLARE entry jsonb;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Safely committed receipt page checkpoints are immutable'; END IF;
  SELECT * INTO job FROM etsy_receipt_jobs WHERE id=NEW.job_id AND workspace_id=NEW.workspace_id;
  IF job.id IS NULL OR NOT pp_receipt_active(job.workspace_id,job.shop_id,job.id::text) OR job.scan_epoch<>NEW.scan_epoch OR job.phase<>NEW.phase OR job.next_offset<>NEW."offset" OR NEW."offset"+jsonb_array_length(NEW.entries)>NEW.provider_count THEN RAISE EXCEPTION 'A receipt checkpoint belongs to its exact current page claim'; END IF;
  IF NEW.phase='ingesting' THEN
    FOR entry IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
      IF entry->>'disposition'='persisted' THEN
        IF NOT EXISTS(SELECT 1 FROM etsy_order_receipts r JOIN etsy_receipt_observations o ON o.receipt_id=r.id AND o.workspace_id=r.workspace_id WHERE r.workspace_id=NEW.workspace_id AND r.shop_id=job.shop_id AND r.external_shop_id=job.external_shop_id AND r.receipt_id=entry->>'receiptId' AND o.source_hash=entry->>'sourceHash') THEN RAISE EXCEPTION 'Receipt and line evidence must be safely stored before its page advances'; END IF;
      ELSIF entry->>'disposition'<>'skipped_unpaid' OR entry->>'disposition' IS NULL THEN RAISE EXCEPTION 'A receipt page records an explicit saved or unpaid disposition'; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_pages_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_receipt_pages FOR EACH ROW EXECUTE FUNCTION pp_receipt_page_guard();

CREATE FUNCTION pp_receipt_no_bundle_append() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM etsy_order_receipts r WHERE r.order_id=NEW.order_id) THEN RAISE EXCEPTION 'Imported Etsy orders are read-only outside reconciliation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_receipt_no_generic_bundle_append BEFORE INSERT ON order_lines FOR EACH ROW EXECUTE FUNCTION pp_receipt_no_bundle_append();
COMMIT;
