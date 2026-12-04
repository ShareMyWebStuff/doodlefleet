BEGIN;
-- A cancelled child remains durable history and is never eligible for a claim.
ALTER TABLE "etsy_sync_jobs" DROP CONSTRAINT "etsy_sync_jobs_state_check";
ALTER TABLE "etsy_sync_jobs" ADD CONSTRAINT "etsy_sync_jobs_state_check" CHECK("status" IN ('queued','running','completed','partial','failed','needs_attention','cancelled') AND ("status"<>'running' OR ("lease_id" IS NOT NULL AND "lease_expires_at" IS NOT NULL)) AND "attempt_count">=0 AND "retry_attempt">=0);
CREATE TABLE "scheduled_listing_updates" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"listing_id" TEXT NOT NULL,"shop_id" TEXT NOT NULL,
 "listing_title" VARCHAR(200) NOT NULL,"shop_name" VARCHAR(200) NOT NULL,"requester_id" TEXT NOT NULL,"requester_name" TEXT NOT NULL,
 "status" VARCHAR(24) NOT NULL DEFAULT 'preview',"version" INTEGER NOT NULL DEFAULT 1,
 "scheduled_at" TIMESTAMPTZ(6) NOT NULL,"local_date" VARCHAR(10) NOT NULL,"local_time" VARCHAR(5) NOT NULL,"time_zone" VARCHAR(80) NOT NULL,"disambiguation" VARCHAR(10),
 "approval_id" UUID NOT NULL,"approval_revision" INTEGER NOT NULL,"approval_fingerprint" VARCHAR(64) NOT NULL,
 "title_version" INTEGER NOT NULL,"editor_version" INTEGER NOT NULL,"listing_updated_at" TIMESTAMPTZ(6) NOT NULL,
 "review_id" UUID NOT NULL,"review_fingerprint" VARCHAR(64) NOT NULL,"decisions" JSONB NOT NULL,"changes" JSONB NOT NULL,"fingerprint" VARCHAR(64) NOT NULL,
 "request_key" UUID NOT NULL,"request_fingerprint" VARCHAR(64) NOT NULL,"confirmation_key" UUID,"sync_job_id" UUID,
 "confirmed_at" TIMESTAMPTZ(6),"outbound_started_at" TIMESTAMPTZ(6),"actual_attempt_at" TIMESTAMPTZ(6),"confirmed_outcome_at" TIMESTAMPTZ(6),"cancelled_at" TIMESTAMPTZ(6),
 "last_error" VARCHAR(2000),"error_kind" VARCHAR(80),"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "scheduled_listing_updates_pkey" PRIMARY KEY("id"),
 CONSTRAINT "scheduled_listing_updates_status" CHECK("status" IN('preview','pending','executing','paused','completed','cancelled','uncertain')),
 CONSTRAINT "scheduled_listing_updates_version" CHECK("version">0),
 CONSTRAINT "scheduled_listing_updates_disambiguation" CHECK("disambiguation" IS NULL OR "disambiguation" IN('earlier','later')),
 CONSTRAINT "scheduled_listing_updates_workspace_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "scheduled_listing_updates_listing_fkey" FOREIGN KEY("listing_id","workspace_id") REFERENCES "listings"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "scheduled_listing_updates_job_fkey" FOREIGN KEY("sync_job_id","workspace_id") REFERENCES "etsy_sync_jobs"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "scheduled_listing_updates_scope_key" ON "scheduled_listing_updates"("id","workspace_id");
CREATE UNIQUE INDEX "scheduled_listing_updates_request_key" ON "scheduled_listing_updates"("workspace_id","request_key");
CREATE UNIQUE INDEX "scheduled_listing_updates_sync_job_key" ON "scheduled_listing_updates"("sync_job_id");
CREATE INDEX "scheduled_listing_updates_queue_idx" ON "scheduled_listing_updates"("workspace_id","status","scheduled_at");
CREATE TABLE "scheduled_listing_events" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"schedule_id" UUID NOT NULL,"actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,
 "action" VARCHAR(48) NOT NULL,"outcome" VARCHAR(24) NOT NULL,"request_key" UUID,"details" JSONB NOT NULL DEFAULT '{}',"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "scheduled_listing_events_pkey" PRIMARY KEY("id"),
 CONSTRAINT "scheduled_listing_events_schedule_fkey" FOREIGN KEY("schedule_id","workspace_id") REFERENCES "scheduled_listing_updates"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "scheduled_listing_events_request_key" ON "scheduled_listing_events"("workspace_id","request_key");
CREATE INDEX "scheduled_listing_events_history_idx" ON "scheduled_listing_events"("workspace_id","schedule_id","created_at");
COMMIT;
