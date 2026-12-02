BEGIN;

-- CreateTable
CREATE TABLE "etsy_publish_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "signoff_id" UUID NOT NULL,
    "approval_revision" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "write_plan" JSONB NOT NULL,
    "translator_version" VARCHAR(100) NOT NULL,
    "connection_id" TEXT NOT NULL,
    "connection_generation" INTEGER NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(80),
    "external_listing_url" VARCHAR(1000),
    "remote_state" VARCHAR(30),
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "phase" VARCHAR(30) NOT NULL DEFAULT 'queued',
    "create_attempted_at" TIMESTAMPTZ(6),
    "create_baseline" JSONB,
    "reconciliation" JSONB,
    "reconcile_listing_id" VARCHAR(80),
    "last_retry_key" UUID,
    "draft_configured_at" TIMESTAMPTZ(6),
    "inventory_configured_at" TIMESTAMPTZ(6),
    "activation_attempted_at" TIMESTAMPTZ(6),
    "verified_at" TIMESTAMPTZ(6),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_attempt" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(40),
    "request_key" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_publish_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_publish_images" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "alt_text" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
    "upload_attempted_at" TIMESTAMPTZ(6),
    "external_image_id" VARCHAR(80),
    "verified_at" TIMESTAMPTZ(6),

    CONSTRAINT "etsy_publish_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_publish_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_publish_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "etsy_publish_jobs_claim_idx" ON "etsy_publish_jobs"("status", "next_attempt_at", "created_at");

-- CreateIndex
CREATE INDEX "etsy_publish_jobs_listing_created_idx" ON "etsy_publish_jobs"("workspace_id", "listing_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_publish_jobs_scope_key" ON "etsy_publish_jobs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_publish_jobs_revision_key" ON "etsy_publish_jobs"("workspace_id", "listing_id", "shop_id", "signoff_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_publish_jobs_request_key" ON "etsy_publish_jobs"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_publish_images_item_key" ON "etsy_publish_images"("job_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_publish_images_position_key" ON "etsy_publish_images"("job_id", "position");

-- CreateIndex
CREATE INDEX "etsy_publish_events_job_created_idx" ON "etsy_publish_events"("job_id", "created_at");

-- AddForeignKey
ALTER TABLE "etsy_publish_jobs" ADD CONSTRAINT "etsy_publish_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_publish_jobs" ADD CONSTRAINT "etsy_publish_jobs_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_publish_jobs" ADD CONSTRAINT "etsy_publish_jobs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_publish_jobs" ADD CONSTRAINT "etsy_publish_jobs_signoff_id_fkey" FOREIGN KEY ("signoff_id") REFERENCES "listing_publication_signoffs"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_publish_images" ADD CONSTRAINT "etsy_publish_images_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_publish_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_publish_events" ADD CONSTRAINT "etsy_publish_events_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_publish_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE etsy_publish_jobs ADD CONSTRAINT etsy_publish_jobs_status_check
CHECK (status IN ('queued','running','failed','needs_attention','published')
  AND phase IN ('queued','preparing','creating','draft_saved','configuring','media','activating','verifying','completed','reconciling')
  AND approval_revision > 0 AND attempt_count >= 0 AND retry_attempt >= 0
  AND (status <> 'running' OR (lease_id IS NOT NULL AND lease_expires_at IS NOT NULL))
  AND (status <> 'published' OR (phase='completed' AND external_listing_id IS NOT NULL AND verified_at IS NOT NULL AND remote_state='active')));
ALTER TABLE etsy_publish_images ADD CONSTRAINT etsy_publish_images_state_check
CHECK (position>=0 AND status IN ('queued','uploading','completed') AND (status<>'completed' OR (external_image_id IS NOT NULL AND verified_at IS NOT NULL)));

CREATE FUNCTION pp_etsy_publish_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE approved listing_publication_signoffs%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retained Etsy publishing evidence cannot be removed'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='INSERT' THEN
    SELECT * INTO approved FROM listing_publication_signoffs WHERE id=NEW.signoff_id;
    IF approved.id IS NULL OR approved.workspace_id<>NEW.workspace_id OR approved.listing_id<>NEW.listing_id
      OR approved.shop_id<>NEW.shop_id OR approved.channel<>'etsy' OR approved.revision<>NEW.approval_revision
      OR approved.fingerprint<>NEW.fingerprint OR approved.snapshot<>NEW.snapshot
      OR NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=NEW.workspace_id AND u.id=NEW.requester_id AND u.role='seller' AND u."emailVerified" AND NOT u.banned)
      OR NOT EXISTS(SELECT 1 FROM approval_requests a WHERE a.id=approved.approval_request_id AND a.status='approved' AND a.subject_kind='listing_publication')
    THEN RAISE EXCEPTION 'Etsy publication requires an exact owner-approved workspace listing revision'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.listing_id,NEW.shop_id,NEW.signoff_id,NEW.approval_revision,NEW.fingerprint,NEW.snapshot,NEW.write_plan,NEW.translator_version,NEW.external_shop_id,NEW.external_shop_name,NEW.request_key,NEW.requester_id,NEW.requester_name,NEW.created_at)
      IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.listing_id,OLD.shop_id,OLD.signoff_id,OLD.approval_revision,OLD.fingerprint,OLD.snapshot,OLD.write_plan,OLD.translator_version,OLD.external_shop_id,OLD.external_shop_name,OLD.request_key,OLD.requester_id,OLD.requester_name,OLD.created_at)
    THEN RAISE EXCEPTION 'The exact Etsy publication approval and destination are immutable'; END IF;
    IF OLD.external_listing_id IS NOT NULL AND NEW.external_listing_id IS DISTINCT FROM OLD.external_listing_id
    THEN RAISE EXCEPTION 'A retained Etsy listing ID cannot be replaced or cleared'; END IF;
    IF OLD.create_attempted_at IS NOT NULL AND NEW.create_attempted_at IS NULL AND (OLD.external_listing_id IS NOT NULL OR NEW.error_kind IS DISTINCT FROM 'create_rejected')
    THEN RAISE EXCEPTION 'An uncertain Etsy create attempt cannot be reset'; END IF;
    IF (NEW.connection_id,NEW.connection_generation) IS DISTINCT FROM (OLD.connection_id,OLD.connection_generation)
      AND NOT(OLD.status IN ('failed','needs_attention') AND NEW.status='queued' AND NEW.last_retry_key IS NOT NULL AND NEW.last_retry_key IS DISTINCT FROM OLD.last_retry_key)
    THEN RAISE EXCEPTION 'A changed Etsy connection requires explicit owner reconfirmation'; END IF;
    IF OLD.status='published' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Verified Etsy publication evidence is immutable'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_publish_jobs_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_publish_jobs FOR EACH ROW EXECUTE FUNCTION pp_etsy_publish_job_guard();

CREATE FUNCTION pp_etsy_publish_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent etsy_publish_jobs%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retained Etsy gallery receipts cannot be removed'; END IF;
  SELECT * INTO parent FROM etsy_publish_jobs WHERE id=NEW.job_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(parent.snapshot->'media'->'items') item WHERE item->>'id'=NEW.item_id::text AND (item->>'position')::integer=NEW.position AND item->>'checksum'=NEW.checksum AND item->>'altText'=NEW.alt_text)
  THEN RAISE EXCEPTION 'An Etsy gallery receipt must match the exact signed-off media item'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.workspace_id,NEW.job_id,NEW.item_id,NEW.position,NEW.checksum,NEW.alt_text) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.job_id,OLD.item_id,OLD.position,OLD.checksum,OLD.alt_text)
      OR (OLD.external_image_id IS NOT NULL AND NEW.external_image_id IS DISTINCT FROM OLD.external_image_id)
      OR (OLD.status='completed' AND NEW IS DISTINCT FROM OLD)
    THEN RAISE EXCEPTION 'A completed Etsy image receipt and its approved source are immutable'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_publish_images_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_publish_images FOR EACH ROW EXECUTE FUNCTION pp_etsy_publish_image_guard();

CREATE FUNCTION pp_etsy_publish_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Etsy publishing audit events are append-only';
END $$;
CREATE TRIGGER etsy_publish_events_guard BEFORE UPDATE OR DELETE ON etsy_publish_events FOR EACH ROW EXECUTE FUNCTION pp_etsy_publish_event_guard();

-- PP027 and publication share one canonical external-identity registry. Keep
-- every import invariant and accept publication source evidence only when an
-- append-only observation belongs to the exact retained, owner-confirmed job.
CREATE OR REPLACE FUNCTION pp_etsy_external_listing_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Confirmed Etsy listing identities and history are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the workspace owner may bind Etsy listings'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.shop_id,NEW.listing_id,NEW.external_shop_id,NEW.external_listing_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.listing_id,OLD.external_shop_id,OLD.external_listing_id,OLD.created_at) OR NEW.source_sequence<OLD.source_sequence OR OLD.product_id IS NOT NULL AND NEW.product_id IS DISTINCT FROM OLD.product_id) THEN RAISE EXCEPTION 'An external listing retains its original local identity and monotonic source order'; END IF;
  IF NOT EXISTS(SELECT 1 FROM etsy_import_batches b JOIN etsy_import_items i ON i.batch_id=b.id AND i.workspace_id=b.workspace_id WHERE b.workspace_id=NEW.workspace_id AND b.shop_id=NEW.shop_id AND b.external_shop_id=NEW.external_shop_id AND b.sequence=NEW.source_sequence AND i.external_listing_id=NEW.external_listing_id AND i.payload=NEW.payload AND i.snapshot_hash=NEW.payload_hash)
    AND NOT EXISTS(
      SELECT 1 FROM etsy_publish_jobs j JOIN etsy_publish_events e ON e.job_id=j.id AND e.workspace_id=j.workspace_id
      WHERE j.workspace_id=NEW.workspace_id AND j.listing_id=NEW.listing_id AND j.shop_id=NEW.shop_id
        AND j.external_shop_id=NEW.external_shop_id AND j.external_listing_id=NEW.external_listing_id
        AND j.requester_id=NEW.actor_id AND e.actor_id=NEW.actor_id
        AND j.snapshot->'listing'->'product'->>'id' IS NOT DISTINCT FROM NEW.product_id::text
        AND e.event='etsy_identity_observed' AND e.details->>'externalListingId'=NEW.external_listing_id
        AND e.details->>'sourceSequence'=NEW.source_sequence::text
        AND e.details->'payload'=NEW.payload AND e.details->>'payloadHash'=NEW.payload_hash
    )
  THEN RAISE EXCEPTION 'A permanent identity requires its exact reviewed Etsy source or retained publication observation'; END IF;
  IF NEW.payload->>'listingId' IS DISTINCT FROM NEW.external_listing_id THEN RAISE EXCEPTION 'The stored Etsy payload retains its listing identity'; END IF;
  IF NEW.product_id IS NOT NULL AND (EXISTS(SELECT 1 FROM listing_editor_states e WHERE e.listing_id=NEW.listing_id AND e.workspace_id=NEW.workspace_id AND e.product_id IS NOT NULL AND e.product_id<>NEW.product_id) OR EXISTS(SELECT 1 FROM product_listing_links l WHERE l.listing_id=NEW.listing_id AND l.workspace_id=NEW.workspace_id AND l.product_id<>NEW.product_id)) THEN RAISE EXCEPTION 'Importing retains the local listing original catalogue product'; END IF;
  RETURN NEW;
END $$;

COMMIT;
