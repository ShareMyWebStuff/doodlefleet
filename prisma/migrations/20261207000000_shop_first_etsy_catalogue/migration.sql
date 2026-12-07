-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "etsy_onboarding" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "etsy_catalog_syncs" (
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'idle',
    "request_key" UUID,
    "connection_id" TEXT,
    "generation" INTEGER,
    "external_shop_id" VARCHAR(80),
    "latest_batch_id" UUID,
    "last_successful_refresh" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "progress" JSONB NOT NULL DEFAULT '{}',
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_catalog_syncs_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "etsy_lifecycle_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(80) NOT NULL,
    "title" VARCHAR(1000) NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'preview',
    "source_item_id" UUID,
    "local_listing_id" TEXT,
    "connection_id" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "write_attempted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "result" JSONB,
    "last_error" VARCHAR(2000),
    "error_kind" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_lifecycle_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_lifecycle_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_lifecycle_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "etsy_catalog_syncs_scope_key" ON "etsy_catalog_syncs"("shop_id", "workspace_id");

-- CreateIndex
CREATE INDEX "etsy_lifecycle_jobs_listing_idx" ON "etsy_lifecycle_jobs"("workspace_id", "shop_id", "external_listing_id", "created_at");

-- CreateIndex
CREATE INDEX "etsy_lifecycle_jobs_lease_idx" ON "etsy_lifecycle_jobs"("status", "lease_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_lifecycle_jobs_scope_key" ON "etsy_lifecycle_jobs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_lifecycle_jobs_request_key" ON "etsy_lifecycle_jobs"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "etsy_lifecycle_events_job_idx" ON "etsy_lifecycle_events"("job_id", "created_at");

-- AddForeignKey
ALTER TABLE "etsy_catalog_syncs" ADD CONSTRAINT "etsy_catalog_syncs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_catalog_syncs" ADD CONSTRAINT "etsy_catalog_syncs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_catalog_syncs" ADD CONSTRAINT "etsy_catalog_syncs_latest_batch_id_workspace_id_fkey" FOREIGN KEY ("latest_batch_id", "workspace_id") REFERENCES "etsy_import_batches"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_lifecycle_jobs" ADD CONSTRAINT "etsy_lifecycle_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_lifecycle_jobs" ADD CONSTRAINT "etsy_lifecycle_jobs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_lifecycle_events" ADD CONSTRAINT "etsy_lifecycle_events_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "etsy_lifecycle_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- One explicitly marked pending onboarding record per workspace; never match by name.
CREATE UNIQUE INDEX "shops_pending_etsy_onboarding_key" ON "shops"("workspace_id") WHERE "etsy_onboarding";
ALTER TABLE "etsy_catalog_syncs" ADD CONSTRAINT "etsy_catalog_syncs_status_check" CHECK ("status" IN ('idle','queued','running','succeeded','failed'));
ALTER TABLE "etsy_lifecycle_jobs" ADD CONSTRAINT "etsy_lifecycle_jobs_action_check" CHECK ("action" IN ('activate','deactivate','delete'));
ALTER TABLE "etsy_lifecycle_jobs" ADD CONSTRAINT "etsy_lifecycle_jobs_status_check" CHECK ("status" IN ('preview','running','completed','cancelled','requires_review','needs_attention'));
-- A held uncertain write must be reconciled before any new operation can run.
CREATE UNIQUE INDEX "etsy_lifecycle_jobs_open_write_key" ON "etsy_lifecycle_jobs"("workspace_id","shop_id","external_listing_id") WHERE "status" IN ('running','needs_attention');

CREATE FUNCTION "guard_etsy_lifecycle_history"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Etsy operation history is retained' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME = 'etsy_lifecycle_events' THEN RAISE EXCEPTION 'Etsy operation events are append only' USING ERRCODE='23514'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.shop_id,NEW.external_shop_id,NEW.external_shop_name,NEW.external_listing_id,NEW.title,NEW.action,NEW.connection_id,NEW.generation,NEW.snapshot,NEW.fingerprint,NEW.request_key,NEW.requester_id,NEW.requester_name,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.shop_id,OLD.external_shop_id,OLD.external_shop_name,OLD.external_listing_id,OLD.title,OLD.action,OLD.connection_id,OLD.generation,OLD.snapshot,OLD.fingerprint,OLD.request_key,OLD.requester_id,OLD.requester_name,OLD.created_at)
  THEN RAISE EXCEPTION 'Etsy operation identity and reviewed snapshot are immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "etsy_lifecycle_jobs_history_guard" BEFORE UPDATE OR DELETE ON "etsy_lifecycle_jobs" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_lifecycle_history"();
CREATE TRIGGER "etsy_lifecycle_events_history_guard" BEFORE UPDATE OR DELETE ON "etsy_lifecycle_events" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_lifecycle_history"();
