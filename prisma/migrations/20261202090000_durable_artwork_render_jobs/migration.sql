BEGIN;

-- CreateTable
CREATE TABLE "render_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "render_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_renders" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "input_version_id" UUID NOT NULL,
    "settings" JSONB NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "renderer_version" VARCHAR(80) NOT NULL,
    "output_key" VARCHAR(500) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'queued',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_attempt" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(2000),
    "output_byte_size" INTEGER,
    "output_width" INTEGER,
    "output_height" INTEGER,
    "output_sha256" VARCHAR(64),
    "output_content_type" VARCHAR(32),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artwork_renders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "render_job_items" (
    "job_id" UUID NOT NULL,
    "render_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,

    CONSTRAINT "render_job_items_pkey" PRIMARY KEY ("job_id","render_id")
);

-- CreateTable
CREATE TABLE "render_retries" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "render_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "render_retries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "render_jobs_workspace_created_idx" ON "render_jobs"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "render_jobs_request_key" ON "render_jobs"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "render_jobs_scope_key" ON "render_jobs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_renders_output_key_key" ON "artwork_renders"("output_key");

-- CreateIndex
CREATE INDEX "artwork_renders_claim_idx" ON "artwork_renders"("status", "next_attempt_at", "lease_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_renders_logical_key" ON "artwork_renders"("workspace_id", "input_version_id", "settings_hash", "renderer_version");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_renders_scope_key" ON "artwork_renders"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "render_job_items_render_idx" ON "render_job_items"("render_id");

-- CreateIndex
CREATE INDEX "render_retries_render_created_idx" ON "render_retries"("render_id", "created_at");

-- AddForeignKey
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_renders" ADD CONSTRAINT "artwork_renders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_renders" ADD CONSTRAINT "artwork_renders_input_version_id_artwork_id_workspace_id_fkey" FOREIGN KEY ("input_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "render_job_items" ADD CONSTRAINT "render_job_items_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "render_jobs"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "render_job_items" ADD CONSTRAINT "render_job_items_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "render_retries" ADD CONSTRAINT "render_retries_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "artwork_renders" ADD CONSTRAINT "artwork_renders_state_check" CHECK (
  "status" IN ('queued','running','completed','failed') AND "attempt_count" >= 0 AND "retry_attempt" BETWEEN 0 AND 3 AND
  jsonb_typeof("settings") = 'object' AND "settings_hash" ~ '^[a-f0-9]{64}$' AND
  "output_key" LIKE 'artwork-previews/' || "workspace_id" || '/' || "id"::text || '/%' AND
  (("status" = 'running' AND "lease_id" IS NOT NULL AND "lease_expires_at" IS NOT NULL) OR ("status" <> 'running' AND "lease_id" IS NULL AND "lease_expires_at" IS NULL)) AND
  (("status" = 'completed' AND "output_byte_size" IS NOT NULL AND "output_width" IS NOT NULL AND "output_height" IS NOT NULL AND "output_sha256" IS NOT NULL AND "output_content_type" IS NOT NULL AND "output_byte_size" BETWEEN 1 AND 104857600 AND "output_width" BETWEEN 1 AND 1600 AND "output_height" BETWEEN 1 AND 1600 AND "output_sha256" ~ '^[a-f0-9]{64}$' AND "output_content_type" = 'image/png' AND "completed_at" IS NOT NULL AND "last_error" IS NULL) OR
   ("status" <> 'completed' AND "output_byte_size" IS NULL AND "output_width" IS NULL AND "output_height" IS NULL AND "output_sha256" IS NULL AND "output_content_type" IS NULL AND "completed_at" IS NULL))
);
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_fingerprint_check" CHECK ("request_fingerprint" ~ '^[a-f0-9]{64}$');

CREATE FUNCTION pp_artwork_render_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Render provenance is retained'; END IF;
  IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed render output is immutable'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.artwork_id,NEW.input_version_id,NEW.settings,NEW.settings_hash,NEW.renderer_version,NEW.output_key,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.artwork_id,OLD.input_version_id,OLD.settings,OLD.settings_hash,OLD.renderer_version,OLD.output_key,OLD.created_at)
    THEN RAISE EXCEPTION 'Render input and settings are immutable'; END IF;
  IF NEW.attempt_count < OLD.attempt_count THEN RAISE EXCEPTION 'Render attempts are retained'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER artwork_render_guard BEFORE UPDATE OR DELETE ON artwork_renders FOR EACH ROW EXECUTE FUNCTION pp_artwork_render_guard();

CREATE FUNCTION pp_render_history_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Render request history is immutable';
END $$;
CREATE TRIGGER render_job_guard BEFORE UPDATE OR DELETE ON render_jobs FOR EACH ROW EXECUTE FUNCTION pp_render_history_guard();
CREATE TRIGGER render_job_item_guard BEFORE UPDATE OR DELETE ON render_job_items FOR EACH ROW EXECUTE FUNCTION pp_render_history_guard();
CREATE TRIGGER render_retry_guard BEFORE UPDATE OR DELETE ON render_retries FOR EACH ROW EXECUTE FUNCTION pp_render_history_guard();

COMMIT;
