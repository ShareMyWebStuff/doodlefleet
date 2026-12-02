BEGIN;
-- CreateTable
CREATE TABLE "scene_batches" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_images" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "display_order" INTEGER NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_revisions" (
    "id" UUID NOT NULL,
    "image_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "template_version_id" UUID NOT NULL,
    "settings" JSONB NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "render_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_assignments" (
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "opening_id" VARCHAR(100) NOT NULL,
    "print_approval_id" UUID NOT NULL,

    CONSTRAINT "scene_assignments_pkey" PRIMARY KEY ("revision_id","opening_id")
);

-- CreateTable
CREATE TABLE "scene_inspections" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "render_id" UUID NOT NULL,
    "output_checksum" VARCHAR(64) NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "full_image_reviewed" BOOLEAN NOT NULL,
    "notes" VARCHAR(2000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_decisions" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "inspection_id" UUID NOT NULL,
    "render_id" UUID NOT NULL,
    "output_checksum" VARCHAR(64) NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "decision" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(2000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "scene_batches_workspace_created_idx" ON "scene_batches"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "scene_batches_scope_key" ON "scene_batches"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_batches_request_key" ON "scene_batches"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "scene_images_scope_key" ON "scene_images"("id", "batch_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_images_order_key" ON "scene_images"("batch_id", "display_order");

-- CreateIndex
CREATE INDEX "scene_revisions_batch_created_idx" ON "scene_revisions"("batch_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "scene_revisions_scope_key" ON "scene_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_revisions_number_key" ON "scene_revisions"("image_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "scene_revisions_request_key" ON "scene_revisions"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "scene_inspections_revision_id_key" ON "scene_inspections"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_inspections_scope_key" ON "scene_inspections"("id", "revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_inspections_revision_scope_key" ON "scene_inspections"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_decisions_revision_id_key" ON "scene_decisions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_decisions_inspection_id_key" ON "scene_decisions"("inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_decisions_revision_scope_key" ON "scene_decisions"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "scene_decisions_inspection_scope_key" ON "scene_decisions"("inspection_id", "revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_approvals_id_scope_key" ON "print_approvals"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_template_versions_id_scope_key" ON "mockup_template_versions"("id", "workspace_id");

-- AddForeignKey
ALTER TABLE "scene_batches" ADD CONSTRAINT "scene_batches_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_images" ADD CONSTRAINT "scene_images_batch_id_workspace_id_fkey" FOREIGN KEY ("batch_id", "workspace_id") REFERENCES "scene_batches"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_revisions" ADD CONSTRAINT "scene_revisions_image_id_batch_id_workspace_id_fkey" FOREIGN KEY ("image_id", "batch_id", "workspace_id") REFERENCES "scene_images"("id", "batch_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_revisions" ADD CONSTRAINT "scene_revisions_batch_id_workspace_id_fkey" FOREIGN KEY ("batch_id", "workspace_id") REFERENCES "scene_batches"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_revisions" ADD CONSTRAINT "scene_revisions_template_version_id_workspace_id_fkey" FOREIGN KEY ("template_version_id", "workspace_id") REFERENCES "mockup_template_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_revisions" ADD CONSTRAINT "scene_revisions_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_revisions" ADD CONSTRAINT "scene_revisions_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "render_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_assignments" ADD CONSTRAINT "scene_assignments_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "scene_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_assignments" ADD CONSTRAINT "scene_assignments_print_approval_id_workspace_id_fkey" FOREIGN KEY ("print_approval_id", "workspace_id") REFERENCES "print_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_inspections" ADD CONSTRAINT "scene_inspections_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "scene_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_inspections" ADD CONSTRAINT "scene_inspections_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_decisions" ADD CONSTRAINT "scene_decisions_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "scene_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_decisions" ADD CONSTRAINT "scene_decisions_inspection_id_revision_id_workspace_id_fkey" FOREIGN KEY ("inspection_id", "revision_id", "workspace_id") REFERENCES "scene_inspections"("id", "revision_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "scene_decisions" ADD CONSTRAINT "scene_decisions_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Extend the existing durable-render invariant without changing the preview
-- and print bounds. Scene files have their own private prefix and PNG limits.
ALTER TABLE artwork_renders DROP CONSTRAINT artwork_renders_state_check;
ALTER TABLE artwork_renders ADD CONSTRAINT artwork_renders_state_check CHECK (COALESCE((
  status IN ('queued','running','completed','failed') AND attempt_count >= 0 AND retry_attempt BETWEEN 0 AND 3 AND
  jsonb_typeof(settings) = 'object' AND settings_hash ~ '^[a-f0-9]{64}$' AND
  ((COALESCE(settings->>'kind','preview') = 'preview' AND output_key LIKE 'artwork-previews/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' IN ('print-preview','print-full') AND output_key LIKE 'artwork-prints/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' = 'scene' AND output_key LIKE 'scene-images/' || workspace_id || '/' || id::text || '/%')) AND
  ((status = 'running' AND lease_id IS NOT NULL AND lease_expires_at IS NOT NULL) OR (status <> 'running' AND lease_id IS NULL AND lease_expires_at IS NULL)) AND
  ((status = 'completed' AND output_byte_size IS NOT NULL AND output_width IS NOT NULL AND output_height IS NOT NULL AND output_sha256 IS NOT NULL AND output_content_type IS NOT NULL AND output_byte_size BETWEEN 1 AND 104857600 AND output_sha256 ~ '^[a-f0-9]{64}$' AND completed_at IS NOT NULL AND last_error IS NULL AND
    ((COALESCE(settings->>'kind','preview') IN ('preview','print-preview') AND output_width BETWEEN 1 AND 1600 AND output_height BETWEEN 1 AND 1600 AND output_content_type = 'image/png') OR
     (settings->>'kind' = 'print-full' AND output_width > 0 AND output_height > 0 AND output_width::bigint * output_height::bigint <= 200000000 AND output_content_type IN ('image/png','image/jpeg')) OR
     (settings->>'kind' = 'scene' AND output_width BETWEEN 1 AND 2400 AND output_height BETWEEN 1 AND 2400 AND output_byte_size <= 33554432 AND output_content_type = 'image/png'))) OR
   (status <> 'completed' AND output_byte_size IS NULL AND output_width IS NULL AND output_height IS NULL AND output_sha256 IS NULL AND output_content_type IS NULL AND completed_at IS NULL))
), false));

ALTER TABLE scene_batches ADD CONSTRAINT scene_batches_values_check CHECK (
  length(trim(name)) > 0 AND request_fingerprint ~ '^[a-f0-9]{64}$'
);
ALTER TABLE scene_images ADD CONSTRAINT scene_images_values_check CHECK (
  display_order BETWEEN 1 AND 20 AND current_revision > 0
);
ALTER TABLE scene_revisions ADD CONSTRAINT scene_revisions_values_check CHECK (COALESCE((
  number > 0 AND settings_hash ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND
  jsonb_typeof(settings) = 'object' AND settings ?& array['kind','format','maxEdge','templateVersionId','assignments'] AND settings->>'kind' = 'scene' AND settings->>'format' = 'png' AND
  settings->>'maxEdge' = '2400' AND settings->>'templateVersionId' = template_version_id::text AND
  jsonb_typeof(settings->'assignments') = 'array' AND jsonb_array_length(settings->'assignments') BETWEEN 1 AND 10
), false));
ALTER TABLE scene_inspections ADD CONSTRAINT scene_inspections_values_check CHECK (
  full_image_reviewed AND output_checksum ~ '^[a-f0-9]{64}$' AND settings_hash ~ '^[a-f0-9]{64}$'
);
ALTER TABLE scene_decisions ADD CONSTRAINT scene_decisions_values_check CHECK (
  decision IN ('approved','rejected') AND output_checksum ~ '^[a-f0-9]{64}$' AND settings_hash ~ '^[a-f0-9]{64}$' AND
  (decision <> 'rejected' OR (reason IS NOT NULL AND length(trim(reason)) > 0))
);

CREATE FUNCTION pp_scene_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Scene sources, inspections and decisions are retained unchanged';
END $$;
CREATE TRIGGER scene_batches_immutable BEFORE UPDATE OR DELETE ON scene_batches FOR EACH ROW EXECUTE FUNCTION pp_scene_immutable_guard();
CREATE TRIGGER scene_revisions_immutable BEFORE UPDATE OR DELETE ON scene_revisions FOR EACH ROW EXECUTE FUNCTION pp_scene_immutable_guard();
CREATE TRIGGER scene_assignments_immutable BEFORE UPDATE OR DELETE ON scene_assignments FOR EACH ROW EXECUTE FUNCTION pp_scene_immutable_guard();
CREATE TRIGGER scene_inspections_immutable BEFORE UPDATE OR DELETE ON scene_inspections FOR EACH ROW EXECUTE FUNCTION pp_scene_immutable_guard();
CREATE TRIGGER scene_decisions_immutable BEFORE UPDATE OR DELETE ON scene_decisions FOR EACH ROW EXECUTE FUNCTION pp_scene_immutable_guard();

CREATE FUNCTION pp_scene_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Ordered scene history is retained'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.current_revision <> 1 THEN RAISE EXCEPTION 'A scene starts at revision one'; END IF;
  ELSE
    IF ROW(NEW.id,NEW.batch_id,NEW.workspace_id,NEW.display_order,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.batch_id,OLD.workspace_id,OLD.display_order,OLD.created_at) THEN RAISE EXCEPTION 'Scene position and ownership are immutable'; END IF;
    IF NEW.current_revision <> OLD.current_revision + 1 OR NOT EXISTS (SELECT 1 FROM scene_revisions r JOIN scene_decisions d ON d.revision_id = r.id AND d.workspace_id = r.workspace_id WHERE r.image_id = OLD.id AND r.number = OLD.current_revision AND d.decision = 'rejected') OR NOT EXISTS (SELECT 1 FROM scene_revisions r WHERE r.image_id = NEW.id AND r.workspace_id = NEW.workspace_id AND r.number = NEW.current_revision) THEN RAISE EXCEPTION 'A new scene revision replaces only its rejected predecessor'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_images_guard BEFORE INSERT OR UPDATE OR DELETE ON scene_images FOR EACH ROW EXECUTE FUNCTION pp_scene_image_guard();

CREATE FUNCTION pp_scene_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  openings jsonb;
  opening jsonb;
  assignment jsonb;
  ordinal bigint;
  paper_ratio double precision;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scene_images i WHERE i.id = NEW.image_id AND i.batch_id = NEW.batch_id AND i.workspace_id = NEW.workspace_id AND ((NEW.number = 1 AND i.current_revision = 1) OR (NEW.number = i.current_revision + 1 AND EXISTS (SELECT 1 FROM scene_revisions p JOIN scene_decisions d ON d.revision_id = p.id AND d.workspace_id = p.workspace_id WHERE p.image_id = i.id AND p.number = i.current_revision AND d.decision = 'rejected')))) THEN RAISE EXCEPTION 'Scene revision must follow its own current rejected image'; END IF;
  SELECT v.openings INTO openings FROM mockup_template_versions v JOIN mockup_templates t ON t.id = v.template_id AND t.workspace_id = v.workspace_id WHERE v.id = NEW.template_version_id AND v.workspace_id = NEW.workspace_id AND t.archived_at IS NULL;
  IF openings IS NULL OR jsonb_array_length(openings) <> jsonb_array_length(NEW.settings->'assignments') THEN RAISE EXCEPTION 'Scene requires an active saved template and every opening'; END IF;
  IF NOT EXISTS (SELECT 1 FROM artwork_renders r JOIN render_job_items j ON j.render_id = r.id AND j.workspace_id = r.workspace_id WHERE r.id = NEW.render_id AND r.workspace_id = NEW.workspace_id AND j.job_id = NEW.job_id AND r.settings = NEW.settings AND r.settings_hash = NEW.settings_hash AND r.output_key LIKE 'scene-images/' || NEW.workspace_id || '/' || r.id::text || '/%') THEN RAISE EXCEPTION 'Scene revision must reference its own exact durable render and job'; END IF;
  FOR opening, ordinal IN SELECT value, ordinality FROM jsonb_array_elements(openings) WITH ORDINALITY LOOP
    assignment := (NEW.settings->'assignments')->(ordinal::integer - 1);
    IF assignment->>'openingId' IS DISTINCT FROM opening->>'id' THEN RAISE EXCEPTION 'Scene assignment order must match the saved opening order'; END IF;
    paper_ratio := CASE opening->'ratio'->>'family' WHEN 'ISO-A' THEN 1 / sqrt(2.0) WHEN '2:3' THEN 2.0/3 WHEN '3:4' THEN 3.0/4 WHEN '4:5' THEN 4.0/5 WHEN '11:14' THEN 11.0/14 WHEN '5:7' THEN 5.0/7 ELSE NULL END;
    IF opening->'ratio'->>'orientation' = 'landscape' THEN paper_ratio := 1 / paper_ratio; END IF;
    IF paper_ratio IS NULL OR NOT EXISTS (SELECT 1 FROM print_approvals p JOIN print_revisions v ON v.id = p.revision_id AND v.workspace_id = p.workspace_id JOIN artwork_renders r ON r.id = p.render_id AND r.workspace_id = p.workspace_id WHERE p.id::text = assignment->>'printApprovalId' AND p.workspace_id = NEW.workspace_id AND p.settings_hash = v.settings_hash AND r.status = 'completed' AND r.settings->>'kind' = 'print-full' AND r.output_sha256 = p.output_checksum AND r.output_width IS NOT NULL AND r.output_height IS NOT NULL AND r.output_width > 0 AND r.output_height > 0 AND r.output_byte_size IS NOT NULL AND r.output_byte_size > 0 AND abs((r.output_width::double precision / r.output_height) / paper_ratio - 1) <= 0.005 AND (ordinal <> 1 OR EXISTS (SELECT 1 FROM artwork_renders scene WHERE scene.id = NEW.render_id AND scene.input_version_id = r.input_version_id AND scene.artwork_id = r.artwork_id))) THEN RAISE EXCEPTION 'Each scene opening needs a same-workspace approved paper with matching ratio'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_revisions_guard BEFORE INSERT ON scene_revisions FOR EACH ROW EXECUTE FUNCTION pp_scene_revision_guard();

CREATE FUNCTION pp_scene_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scene_revisions r WHERE r.id = NEW.revision_id AND r.workspace_id = NEW.workspace_id AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.settings->'assignments') a WHERE a->>'openingId' = NEW.opening_id AND a->>'printApprovalId' = NEW.print_approval_id::text)) THEN RAISE EXCEPTION 'Scene source reference must match its exact revision settings'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_assignments_guard BEFORE INSERT ON scene_assignments FOR EACH ROW EXECUTE FUNCTION pp_scene_assignment_guard();

CREATE FUNCTION pp_scene_inspection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scene_revisions v JOIN scene_images i ON i.id = v.image_id AND i.workspace_id = v.workspace_id JOIN artwork_renders r ON r.id = v.render_id AND r.workspace_id = v.workspace_id WHERE v.id = NEW.revision_id AND v.workspace_id = NEW.workspace_id AND i.current_revision = v.number AND v.render_id = NEW.render_id AND v.settings_hash = NEW.settings_hash AND r.status = 'completed' AND r.output_sha256 = NEW.output_checksum) THEN RAISE EXCEPTION 'Inspection requires the exact completed current scene'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_inspections_guard BEFORE INSERT ON scene_inspections FOR EACH ROW EXECUTE FUNCTION pp_scene_inspection_guard();

CREATE FUNCTION pp_scene_decision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scene_revisions v JOIN scene_images i ON i.id = v.image_id AND i.workspace_id = v.workspace_id JOIN artwork_renders r ON r.id = v.render_id AND r.workspace_id = v.workspace_id JOIN scene_inspections review ON review.id = NEW.inspection_id AND review.revision_id = v.id AND review.workspace_id = v.workspace_id JOIN workspaces w ON w.id = v.workspace_id JOIN "user" actor ON actor.id = NEW.actor_id WHERE v.id = NEW.revision_id AND v.workspace_id = NEW.workspace_id AND i.current_revision = v.number AND v.render_id = NEW.render_id AND v.settings_hash = NEW.settings_hash AND review.settings_hash = NEW.settings_hash AND review.output_checksum = NEW.output_checksum AND review.full_image_reviewed AND r.status = 'completed' AND r.output_sha256 = NEW.output_checksum AND w.owner_id = actor.id AND actor.role = 'seller' AND actor."emailVerified" = true AND actor.banned = false) THEN RAISE EXCEPTION 'Only the current verified workspace owner can decide an inspected exact scene'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_decisions_guard BEFORE INSERT ON scene_decisions FOR EACH ROW EXECUTE FUNCTION pp_scene_decision_guard();

COMMIT;
