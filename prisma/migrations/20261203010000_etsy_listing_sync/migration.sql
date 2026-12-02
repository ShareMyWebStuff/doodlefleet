BEGIN;

-- CreateTable
CREATE TABLE "etsy_sync_baselines" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "field_key" VARCHAR(160) NOT NULL,
    "field" VARCHAR(20) NOT NULL,
    "external_variation_id" VARCHAR(80),
    "variant_id" UUID,
    "owner" VARCHAR(20) NOT NULL,
    "value" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "source_kind" VARCHAR(30) NOT NULL,
    "source_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "etsy_sync_baselines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_sync_local_stocks" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "external_variation_id" VARCHAR(80) NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_sync_local_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_sync_reviews" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(80) NOT NULL,
    "remote_state" VARCHAR(30) NOT NULL,
    "fields" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_sync_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_sync_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "review_id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "decision_hash" VARCHAR(64) NOT NULL,
    "approval_id" UUID,
    "approval_fingerprint" VARCHAR(64),
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(80) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "request_key" UUID NOT NULL,
    "last_retry_key" UUID,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_attempt" INTEGER NOT NULL DEFAULT 0,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_sync_job_items" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "field_key" VARCHAR(160) NOT NULL,
    "field" VARCHAR(20) NOT NULL,
    "sku" VARCHAR(200),
    "snapshot" JSONB NOT NULL,
    "decision" JSONB NOT NULL,
    "value" JSONB NOT NULL,
    "target" VARCHAR(20) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "write_attempted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "baseline_advanced" BOOLEAN NOT NULL DEFAULT false,
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(40),

    CONSTRAINT "etsy_sync_job_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_sync_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "field_key" VARCHAR(160),
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_sync_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_baselines_field_key" ON "etsy_sync_baselines"("link_id", "field_key");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_local_stocks_variation_key" ON "etsy_sync_local_stocks"("link_id", "external_variation_id");

-- CreateIndex
CREATE INDEX "etsy_sync_reviews_listing_created_idx" ON "etsy_sync_reviews"("workspace_id", "listing_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_reviews_scope_key" ON "etsy_sync_reviews"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_reviews_request_key" ON "etsy_sync_reviews"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "etsy_sync_jobs_claim_idx" ON "etsy_sync_jobs"("status", "next_attempt_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_jobs_scope_key" ON "etsy_sync_jobs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_jobs_decision_key" ON "etsy_sync_jobs"("review_id", "decision_hash");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_jobs_request_key" ON "etsy_sync_jobs"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_sync_job_items_field_key" ON "etsy_sync_job_items"("job_id", "field_key");

-- CreateIndex
CREATE INDEX "etsy_sync_events_job_created_idx" ON "etsy_sync_events"("job_id", "created_at");

-- AddForeignKey
ALTER TABLE "etsy_sync_baselines" ADD CONSTRAINT "etsy_sync_baselines_link_id_workspace_id_fkey" FOREIGN KEY ("link_id", "workspace_id") REFERENCES "etsy_external_listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_local_stocks" ADD CONSTRAINT "etsy_sync_local_stocks_link_id_workspace_id_fkey" FOREIGN KEY ("link_id", "workspace_id") REFERENCES "etsy_external_listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_reviews" ADD CONSTRAINT "etsy_sync_reviews_link_id_workspace_id_fkey" FOREIGN KEY ("link_id", "workspace_id") REFERENCES "etsy_external_listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_jobs" ADD CONSTRAINT "etsy_sync_jobs_link_id_workspace_id_fkey" FOREIGN KEY ("link_id", "workspace_id") REFERENCES "etsy_external_listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_jobs" ADD CONSTRAINT "etsy_sync_jobs_review_id_workspace_id_fkey" FOREIGN KEY ("review_id", "workspace_id") REFERENCES "etsy_sync_reviews"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_job_items" ADD CONSTRAINT "etsy_sync_job_items_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_sync_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_sync_events" ADD CONSTRAINT "etsy_sync_events_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_sync_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE etsy_sync_baselines ADD CONSTRAINT etsy_sync_baselines_shape_check CHECK(version>0 AND field IN ('title','description','tags','price','stock') AND owner=CASE WHEN field='stock' THEN 'etsy' ELSE 'peppypress' END AND source_kind IN ('publication','decision'));
ALTER TABLE etsy_sync_local_stocks ADD CONSTRAINT etsy_sync_local_stocks_quantity_check CHECK(quantity>=0 AND quantity<=999 AND version>0);
ALTER TABLE etsy_sync_jobs ADD CONSTRAINT etsy_sync_jobs_state_check CHECK(status IN ('queued','running','completed','partial','failed','needs_attention') AND (status<>'running' OR (lease_id IS NOT NULL AND lease_expires_at IS NOT NULL)) AND attempt_count>=0 AND retry_attempt>=0);
ALTER TABLE etsy_sync_job_items ADD CONSTRAINT etsy_sync_job_items_state_check CHECK(status IN ('queued','running','confirmed','local_saved','failed','needs_attention','unavailable','requires_review') AND target IN ('local','etsy','both') AND (status NOT IN ('confirmed','local_saved') OR confirmed_at IS NOT NULL) AND (NOT baseline_advanced OR status='confirmed'));

CREATE FUNCTION pp_etsy_sync_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Saved Etsy sync comparisons are immutable'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) OR NOT EXISTS(SELECT 1 FROM etsy_external_listings l WHERE l.id=NEW.link_id AND l.workspace_id=NEW.workspace_id AND l.listing_id=NEW.listing_id AND l.shop_id=NEW.shop_id AND l.external_shop_id=NEW.external_shop_id AND l.external_listing_id=NEW.external_listing_id)
    OR jsonb_typeof(NEW.fields)<>'array' OR jsonb_array_length(NEW.fields)>10000
    OR (SELECT count(*) FROM jsonb_array_elements(NEW.fields))<>(SELECT count(DISTINCT field->>'fieldKey') FROM jsonb_array_elements(NEW.fields) field)
  THEN RAISE EXCEPTION 'Only a verified owner may record an exact linked-listing sync comparison'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_sync_reviews_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_sync_reviews FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_review_guard();

CREATE FUNCTION pp_etsy_sync_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Etsy sync decisions and results are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='INSERT' THEN
    IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.requester_id) OR NOT EXISTS(SELECT 1 FROM etsy_sync_reviews r WHERE r.id=NEW.review_id AND r.workspace_id=NEW.workspace_id AND r.link_id=NEW.link_id AND r.listing_id=NEW.listing_id AND r.shop_id=NEW.shop_id AND r.fingerprint=NEW.fingerprint AND r.external_shop_id=NEW.external_shop_id AND r.external_listing_id=NEW.external_listing_id AND r.connection_id=NEW.connection_id AND r.connection_generation=NEW.connection_generation)
    THEN RAISE EXCEPTION 'A sync job requires its exact verified-owner reviewed listing and destination'; END IF;
    IF NEW.approval_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM listing_publication_signoffs a WHERE a.id=NEW.approval_id AND a.workspace_id=NEW.workspace_id AND a.listing_id=NEW.listing_id AND a.shop_id=NEW.shop_id AND a.channel='etsy' AND a.fingerprint=NEW.approval_fingerprint)
    THEN RAISE EXCEPTION 'A material sync job requires an exact workspace publication approval'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.link_id,NEW.listing_id,NEW.shop_id,NEW.review_id,NEW.fingerprint,NEW.decision_hash,NEW.approval_id,NEW.approval_fingerprint,NEW.external_shop_id,NEW.external_shop_name,NEW.external_listing_id,NEW.request_key,NEW.requester_id,NEW.requester_name,NEW.created_at)
      IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.link_id,OLD.listing_id,OLD.shop_id,OLD.review_id,OLD.fingerprint,OLD.decision_hash,OLD.approval_id,OLD.approval_fingerprint,OLD.external_shop_id,OLD.external_shop_name,OLD.external_listing_id,OLD.request_key,OLD.requester_id,OLD.requester_name,OLD.created_at)
    THEN RAISE EXCEPTION 'The reviewed Etsy sync identity, authority and selected decision are immutable'; END IF;
    IF (NEW.connection_id,NEW.connection_generation) IS DISTINCT FROM (OLD.connection_id,OLD.connection_generation) AND NOT(OLD.status IN ('failed','partial','needs_attention') AND NEW.status='queued' AND NEW.last_retry_key IS NOT NULL AND NEW.last_retry_key IS DISTINCT FROM OLD.last_retry_key)
    THEN RAISE EXCEPTION 'A changed sync connection requires explicit owner retry'; END IF;
    IF OLD.status='completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A completed sync receipt is immutable'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_sync_jobs_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_sync_jobs FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_job_guard();

CREATE FUNCTION pp_etsy_sync_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent etsy_sync_jobs%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Field decisions and confirmed sync results are retained'; END IF;
  SELECT * INTO parent FROM etsy_sync_jobs WHERE id=NEW.job_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL THEN RAISE EXCEPTION 'A sync field belongs to its exact workspace job'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS(SELECT 1 FROM etsy_sync_reviews r,jsonb_array_elements(r.fields) field WHERE r.id=parent.review_id AND r.workspace_id=NEW.workspace_id AND field=NEW.snapshot AND field->>'fieldKey'=NEW.field_key AND field->>'field'=NEW.field)
      OR NEW.decision->>'fieldKey' IS DISTINCT FROM NEW.field_key OR NEW.decision->>'choice' NOT IN ('keep_local','accept_remote','merge')
    THEN RAISE EXCEPTION 'Only exact fields in the saved comparison can receive a decision'; END IF;
    IF EXISTS(SELECT 1 FROM etsy_sync_job_items i JOIN etsy_sync_jobs j ON j.id=i.job_id AND j.workspace_id=i.workspace_id WHERE j.review_id=parent.review_id AND i.field_key=NEW.field_key)
    THEN RAISE EXCEPTION 'This reviewed field already has one retained decision'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.job_id,NEW.field_key,NEW.field,NEW.sku,NEW.snapshot,NEW.decision,NEW.value,NEW.target) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.job_id,OLD.field_key,OLD.field,OLD.sku,OLD.snapshot,OLD.decision,OLD.value,OLD.target)
      OR OLD.status IN ('confirmed','local_saved','requires_review') AND NEW IS DISTINCT FROM OLD
    THEN RAISE EXCEPTION 'Confirmed or review-blocked field decisions are immutable'; END IF;
    IF OLD.write_attempted_at IS NOT NULL AND NEW.write_attempted_at IS NULL THEN RAISE EXCEPTION 'An unconfirmed remote write marker cannot be cleared'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_sync_job_items_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_sync_job_items FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_item_guard();

CREATE FUNCTION pp_etsy_sync_baseline_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE valid_source boolean:=false;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Confirmed sync baselines are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the verified workspace owner may confirm a sync baseline'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.link_id,NEW.field_key,NEW.field,NEW.external_variation_id,NEW.variant_id,NEW.owner) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.link_id,OLD.field_key,OLD.field,OLD.external_variation_id,OLD.variant_id,OLD.owner) OR NEW.version<>OLD.version+1 OR NEW.source_id=OLD.source_id)
  THEN RAISE EXCEPTION 'A baseline advances once for a new confirmed exact-field outcome'; END IF;
  IF NEW.source_kind='decision' THEN
    SELECT EXISTS(SELECT 1 FROM etsy_sync_job_items i JOIN etsy_sync_jobs j ON j.id=i.job_id AND j.workspace_id=i.workspace_id WHERE i.id::text=NEW.source_id AND j.link_id=NEW.link_id AND j.workspace_id=NEW.workspace_id AND j.requester_id=NEW.actor_id AND i.field_key=NEW.field_key AND i.field=NEW.field AND i.status='confirmed' AND i.baseline_advanced AND i.value=NEW.value AND i.confirmed_at=NEW.confirmed_at AND (i.snapshot->>'baselineVersion')::integer=NEW.version-1) INTO valid_source;
  ELSIF TG_OP='INSERT' AND NEW.source_kind='publication' AND NEW.version=1 THEN
    SELECT EXISTS(
      SELECT 1 FROM etsy_publish_jobs j JOIN etsy_external_listings l ON l.workspace_id=j.workspace_id AND l.listing_id=j.listing_id AND l.shop_id=j.shop_id AND l.external_shop_id=j.external_shop_id AND l.external_listing_id=j.external_listing_id
      WHERE j.id::text=NEW.source_id AND l.id=NEW.link_id AND j.workspace_id=NEW.workspace_id AND j.status='published' AND j.verified_at=NEW.confirmed_at AND j.requester_id=NEW.actor_id
      AND (NEW.field IN ('title','description','tags') AND NEW.external_variation_id IS NULL AND NEW.variant_id IS NULL AND NEW.field_key=NEW.field AND j.snapshot->'listing'->NEW.field=NEW.value
        OR NEW.field IN ('price','stock') AND EXISTS(
          SELECT 1 FROM etsy_publish_events e,jsonb_array_elements(e.details->'payload'->'variations') historical,jsonb_array_elements(j.snapshot->'variants') variant,jsonb_array_elements(j.write_plan->'inventory'->'products') product
          WHERE e.job_id=j.id AND e.event='etsy_identity_observed' AND e.details->'payload'->>'state'='active'
            AND historical->>'variationId'=NEW.external_variation_id AND historical->>'sku'=variant->>'sku' AND variant->>'id'=NEW.variant_id::text AND product->>'sku'=historical->>'sku'
            AND NEW.field_key=NEW.external_variation_id||':'||NEW.field
            AND NEW.value=CASE WHEN NEW.field='stock' THEN product->'offerings'->0->'quantity' ELSE jsonb_build_object('minor',product->'offerings'->0->'priceMinor','currency',j.write_plan->'inventory'->'currency') END
        ))
    ) INTO valid_source;
  END IF;
  IF NOT valid_source THEN RAISE EXCEPTION 'A baseline requires its exact confirmed publication or explicit field decision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_sync_baselines_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_sync_baselines FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_baseline_guard();

CREATE FUNCTION pp_etsy_sync_stock_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Local stock projections and their history are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) OR NOT EXISTS(SELECT 1 FROM etsy_external_variations v WHERE v.link_id=NEW.link_id AND v.workspace_id=NEW.workspace_id AND v.external_variation_id=NEW.external_variation_id AND v.variant_id=NEW.variant_id AND v.active)
  THEN RAISE EXCEPTION 'A stock projection requires the current owner and exact workspace variation'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.link_id,NEW.external_variation_id,NEW.variant_id) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.link_id,OLD.external_variation_id,OLD.variant_id) OR NEW.version<>OLD.version+1)
  THEN RAISE EXCEPTION 'A local stock projection retains its exact variation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_sync_local_stocks_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_sync_local_stocks FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_stock_guard();

CREATE FUNCTION pp_etsy_sync_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Sync decision history is append-only';
END $$;
CREATE TRIGGER etsy_sync_events_guard BEFORE UPDATE OR DELETE ON etsy_sync_events FOR EACH ROW EXECUTE FUNCTION pp_etsy_sync_event_guard();

COMMIT;
