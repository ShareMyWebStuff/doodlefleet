BEGIN;
-- DropIndex
DROP INDEX "approval_requests_listing_version_key";

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "personalisation_preview_id" UUID,
ADD COLUMN     "personalisation_revision_id" UUID,
ADD COLUMN     "subject_kind" VARCHAR(24) NOT NULL DEFAULT 'title',
ADD COLUMN     "subject_snapshot" JSONB;

-- CreateTable
CREATE TABLE "personalisation_templates" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "personalisation_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personalisation_revisions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "print_approval_id" UUID NOT NULL,
    "field" JSONB NOT NULL,
    "policy" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "personalisation_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personalisation_previews" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "renderer_version" VARCHAR(160) NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'processing',
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "metrics" JSONB,
    "failure_reason" VARCHAR(40),
    "byte_size" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" VARCHAR(64),
    "actor_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "personalisation_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personalisation_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "revision_id" UUID NOT NULL,
    "preview_id" UUID NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "personalisation_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_templates_listing_id_key" ON "personalisation_templates"("listing_id");

-- CreateIndex
CREATE INDEX "personalisation_templates_workspace_updated_idx" ON "personalisation_templates"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_templates_scope_key" ON "personalisation_templates"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_templates_destination_key" ON "personalisation_templates"("listing_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_templates_listing_scope_key" ON "personalisation_templates"("id", "listing_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_revisions_scope_key" ON "personalisation_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_revisions_number_key" ON "personalisation_revisions"("template_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_previews_object_key_key" ON "personalisation_previews"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_previews_scope_key" ON "personalisation_previews"("id", "revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_previews_renderer_key" ON "personalisation_previews"("revision_id", "renderer_version");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_revision_id_key" ON "personalisation_versions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_approval_request_id_key" ON "personalisation_versions"("approval_request_id");

-- CreateIndex
CREATE INDEX "personalisation_versions_workspace_effective_idx" ON "personalisation_versions"("workspace_id", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_number_key" ON "personalisation_versions"("template_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_revision_scope_key" ON "personalisation_versions"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_request_scope_key" ON "personalisation_versions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "personalisation_versions_effective_key" ON "personalisation_versions"("template_id", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_personalisation_revision_id_key" ON "approval_requests"("personalisation_revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_id_scope_key" ON "approval_requests"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_personalisation_scope_key" ON "approval_requests"("personalisation_revision_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_personalisation_revision_id_workspace_id_fkey" FOREIGN KEY ("personalisation_revision_id", "workspace_id") REFERENCES "personalisation_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_personalisation_preview_id_personalisati_fkey" FOREIGN KEY ("personalisation_preview_id", "personalisation_revision_id", "workspace_id") REFERENCES "personalisation_previews"("id", "revision_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_templates" ADD CONSTRAINT "personalisation_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_templates" ADD CONSTRAINT "personalisation_templates_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_revisions" ADD CONSTRAINT "personalisation_revisions_template_id_listing_id_workspace_fkey" FOREIGN KEY ("template_id", "listing_id", "workspace_id") REFERENCES "personalisation_templates"("id", "listing_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_revisions" ADD CONSTRAINT "personalisation_revisions_print_approval_id_workspace_id_fkey" FOREIGN KEY ("print_approval_id", "workspace_id") REFERENCES "print_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_previews" ADD CONSTRAINT "personalisation_previews_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "personalisation_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_versions" ADD CONSTRAINT "personalisation_versions_template_id_workspace_id_fkey" FOREIGN KEY ("template_id", "workspace_id") REFERENCES "personalisation_templates"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_versions" ADD CONSTRAINT "personalisation_versions_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "personalisation_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_versions" ADD CONSTRAINT "personalisation_versions_preview_id_revision_id_workspace__fkey" FOREIGN KEY ("preview_id", "revision_id", "workspace_id") REFERENCES "personalisation_previews"("id", "revision_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "personalisation_versions" ADD CONSTRAINT "personalisation_versions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Title review keeps its exact original uniqueness boundary. Personalisation
-- requests use a separate immutable subject version in the same PP-005 queue.
DROP INDEX approval_requests_pending_listing_key;
CREATE UNIQUE INDEX approval_requests_listing_version_key ON approval_requests(listing_id,title_version) WHERE subject_kind = 'title';
CREATE UNIQUE INDEX approval_requests_pending_listing_key ON approval_requests(workspace_id,listing_id,subject_kind) WHERE status = 'pending';
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (
  (subject_kind = 'title' AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND subject_snapshot IS NULL) OR
  (subject_kind = 'personalisation' AND personalisation_revision_id IS NOT NULL AND personalisation_preview_id IS NOT NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot) = 'object')
);
ALTER TABLE personalisation_templates ADD CONSTRAINT personalisation_templates_values_check CHECK (current_revision > 0);
ALTER TABLE personalisation_revisions ADD CONSTRAINT personalisation_revisions_values_check CHECK (COALESCE((
  number > 0 AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(field) = 'object' AND jsonb_typeof(policy) = 'object' AND
  field->>'fontId' IN ('geist','geist-mono') AND field->>'overflow' IN ('reject','shrink') AND field->>'align' IN ('left','center','right') AND
  jsonb_typeof(field->'sampleText') = 'string' AND jsonb_typeof(field->'bounds') = 'object' AND
  jsonb_typeof(policy->'buyerApprovalRequired') = 'boolean' AND (policy->>'revisionAllowance')::integer BETWEEN 0 AND 20 AND
  (policy->>'reminderHours')::integer BETWEEN 1 AND 720 AND policy->>'reminderReference' = 'proof_sent'
), false));
ALTER TABLE personalisation_previews ADD CONSTRAINT personalisation_previews_values_check CHECK (
  status IN ('processing','completed','invalid','failed') AND object_key LIKE 'personalisation-previews/' || workspace_id || '/' || revision_id::text || '/' || id::text || '/%' AND
  ((status = 'processing' AND operation_id IS NOT NULL AND operation_expires_at IS NOT NULL) OR (status <> 'processing' AND operation_id IS NULL AND operation_expires_at IS NULL)) AND
  ((status = 'completed' AND completed_at IS NOT NULL AND metrics IS NOT NULL AND jsonb_typeof(metrics) = 'array' AND width IS NOT NULL AND height IS NOT NULL AND byte_size IS NOT NULL AND sha256 IS NOT NULL AND width BETWEEN 1 AND 1600 AND height BETWEEN 1 AND 1600 AND byte_size BETWEEN 1 AND 16777216 AND sha256 ~ '^[a-f0-9]{64}$') OR
   (status = 'invalid' AND completed_at IS NOT NULL AND metrics IS NOT NULL AND jsonb_typeof(metrics) = 'array' AND width IS NULL AND height IS NULL AND byte_size IS NULL AND sha256 IS NULL) OR
   (status IN ('processing','failed') AND completed_at IS NULL AND metrics IS NULL AND width IS NULL AND height IS NULL AND byte_size IS NULL AND sha256 IS NULL))
);
ALTER TABLE personalisation_versions ADD CONSTRAINT personalisation_versions_values_check CHECK (number > 0 AND snapshot_hash ~ '^[a-f0-9]{64}$' AND jsonb_typeof(snapshot) = 'object' AND effective_at = created_at);

CREATE FUNCTION pp_personalisation_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Personalisation design, policy and effective approval history are retained unchanged';
END $$;
CREATE TRIGGER personalisation_revisions_immutable BEFORE UPDATE OR DELETE ON personalisation_revisions FOR EACH ROW EXECUTE FUNCTION pp_personalisation_immutable_guard();
CREATE TRIGGER personalisation_versions_immutable BEFORE UPDATE OR DELETE ON personalisation_versions FOR EACH ROW EXECUTE FUNCTION pp_personalisation_immutable_guard();

CREATE FUNCTION pp_personalisation_template_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Personalisation listing history is retained'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Personalisation template ownership is immutable'; END IF;
  IF NEW.current_revision <> OLD.current_revision + 1 OR NOT EXISTS (SELECT 1 FROM personalisation_revisions r WHERE r.template_id = NEW.id AND r.workspace_id = NEW.workspace_id AND r.number = NEW.current_revision) THEN RAISE EXCEPTION 'A personalisation edit must advance to its exact next revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER personalisation_templates_guard BEFORE UPDATE OR DELETE ON personalisation_templates FOR EACH ROW EXECUTE FUNCTION pp_personalisation_template_guard();

CREATE FUNCTION pp_personalisation_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM personalisation_templates t WHERE t.id = NEW.template_id AND t.listing_id = NEW.listing_id AND t.workspace_id = NEW.workspace_id AND ((NEW.number = 1 AND t.current_revision = 1) OR NEW.number = t.current_revision + 1)) THEN RAISE EXCEPTION 'Personalisation revision must follow its own current listing template'; END IF;
  IF NOT EXISTS (SELECT 1 FROM print_approvals a JOIN print_revisions p ON p.id = a.revision_id AND p.workspace_id = a.workspace_id JOIN artwork_renders r ON r.id = a.render_id AND r.workspace_id = a.workspace_id WHERE a.id = NEW.print_approval_id AND a.workspace_id = NEW.workspace_id AND a.settings_hash = p.settings_hash AND r.status = 'completed' AND r.output_sha256 = a.output_checksum AND r.settings->>'kind' = 'print-full' AND (NEW.field->'bounds'->>'x')::numeric >= 0 AND (NEW.field->'bounds'->>'y')::numeric >= 0 AND (NEW.field->'bounds'->>'width')::numeric > 0 AND (NEW.field->'bounds'->>'height')::numeric > 0 AND (NEW.field->'bounds'->>'x')::numeric + (NEW.field->'bounds'->>'width')::numeric <= r.output_width AND (NEW.field->'bounds'->>'y')::numeric + (NEW.field->'bounds'->>'height')::numeric <= r.output_height) THEN RAISE EXCEPTION 'Personalisation needs an exact approved print and text bounds inside its paper'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER personalisation_revisions_guard BEFORE INSERT ON personalisation_revisions FOR EACH ROW EXECUTE FUNCTION pp_personalisation_revision_guard();

CREATE FUNCTION pp_personalisation_preview_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Personalisation preview provenance is retained'; END IF;
  IF OLD.status IN ('completed','invalid') AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A completed sample result is immutable'; END IF;
  IF ROW(NEW.id,NEW.revision_id,NEW.workspace_id,NEW.renderer_version,NEW.object_key,NEW.actor_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.revision_id,OLD.workspace_id,OLD.renderer_version,OLD.object_key,OLD.actor_id,OLD.created_at) THEN RAISE EXCEPTION 'Personalisation preview context is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER personalisation_previews_guard BEFORE UPDATE OR DELETE ON personalisation_previews FOR EACH ROW EXECUTE FUNCTION pp_personalisation_preview_guard();

CREATE FUNCTION pp_personalisation_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.subject_kind = 'personalisation' THEN RAISE EXCEPTION 'Personalisation decision history is retained'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.subject_kind = 'personalisation' OR NEW.subject_kind = 'personalisation') THEN
    IF OLD.status <> 'pending' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A terminal personalisation decision is immutable'; END IF;
    IF ROW(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.personalisation_revision_id,NEW.personalisation_preview_id,NEW.submitted_title,NEW.previous_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.personalisation_revision_id,OLD.personalisation_preview_id,OLD.submitted_title,OLD.previous_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) THEN RAISE EXCEPTION 'The personalisation review snapshot is immutable'; END IF;
  END IF;
  IF NEW.subject_kind = 'personalisation' AND (TG_OP = 'INSERT' OR NEW.status IN ('approved','changes_requested')) THEN
    IF NOT EXISTS (SELECT 1 FROM personalisation_revisions r JOIN personalisation_templates t ON t.id = r.template_id AND t.workspace_id = r.workspace_id JOIN personalisation_previews p ON p.revision_id = r.id AND p.workspace_id = r.workspace_id JOIN print_approvals a ON a.id = r.print_approval_id AND a.workspace_id = r.workspace_id WHERE r.id = NEW.personalisation_revision_id AND r.listing_id = NEW.listing_id AND r.workspace_id = NEW.workspace_id AND r.number = t.current_revision AND p.id = NEW.personalisation_preview_id AND p.status = 'completed' AND NEW.subject_snapshot->'field' = r.field AND NEW.subject_snapshot->'policy' = r.policy AND NEW.subject_snapshot->'font'->>'id' = r.field->>'fontId' AND NEW.subject_snapshot->'font'->>'sha256' ~ '^[a-f0-9]{64}$' AND NEW.subject_snapshot->'print'->>'approvalId' = a.id::text AND NEW.subject_snapshot->'print'->>'checksum' = a.output_checksum AND NEW.subject_snapshot->'preview'->>'id' = p.id::text AND NEW.subject_snapshot->'preview'->>'sha256' = p.sha256 AND NEW.subject_snapshot->'preview'->>'rendererVersion' = p.renderer_version) THEN RAISE EXCEPTION 'Review must bind the exact current personalisation design, policy and successful font proof'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER personalisation_requests_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_personalisation_request_guard();

CREATE FUNCTION pp_personalisation_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM approval_requests a JOIN personalisation_revisions r ON r.id = a.personalisation_revision_id AND r.workspace_id = a.workspace_id JOIN personalisation_previews p ON p.id = a.personalisation_preview_id AND p.revision_id = r.id AND p.workspace_id = r.workspace_id JOIN personalisation_templates t ON t.id = r.template_id AND t.workspace_id = r.workspace_id JOIN workspaces w ON w.id = r.workspace_id JOIN "user" actor ON actor.id = NEW.actor_id LEFT JOIN workspace_memberships m ON m.workspace_id = w.id AND m.user_id = actor.id WHERE a.id = NEW.approval_request_id AND a.subject_kind = 'personalisation' AND a.status = 'approved' AND a.workspace_id = NEW.workspace_id AND a.personalisation_revision_id = NEW.revision_id AND a.personalisation_preview_id = NEW.preview_id AND a.subject_snapshot = NEW.snapshot AND a.decision_at = NEW.effective_at AND a.decision_actor_id = NEW.actor_id AND a.decision_actor_name = NEW.actor_name AND a.approver_id = NEW.actor_id AND r.template_id = NEW.template_id AND r.number = t.current_revision AND p.status = 'completed' AND actor."emailVerified" = true AND actor.banned = false AND ((actor.id = w.owner_id AND actor.role = 'seller') OR (m.role = 'reviewer' AND actor.role IN ('seller','admin') AND a.authorized_by_id = w.owner_id AND a.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'An effective personalisation version requires its exact current PP-005 merchant approval'; END IF;
  IF NEW.number <> COALESCE((SELECT max(number) FROM personalisation_versions WHERE template_id = NEW.template_id),0) + 1 OR EXISTS (SELECT 1 FROM personalisation_versions WHERE template_id = NEW.template_id AND effective_at >= NEW.effective_at) THEN RAISE EXCEPTION 'Effective personalisation versions advance once in approval-time order'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER personalisation_versions_guard BEFORE INSERT ON personalisation_versions FOR EACH ROW EXECUTE FUNCTION pp_personalisation_version_guard();

COMMIT;
