BEGIN;

-- CreateTable
CREATE TABLE "print_preparations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_preparations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_revisions" (
    "id" UUID NOT NULL,
    "preparation_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "input_version_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "settings" JSONB NOT NULL,
    "geometry" JSONB NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_render_links" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "purpose" VARCHAR(16) NOT NULL,
    "render_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_render_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_visual_reviews" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "render_id" UUID NOT NULL,
    "preview_checksum" VARCHAR(64) NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "clipping_confirmed" BOOLEAN NOT NULL,
    "notes" VARCHAR(2000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_visual_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_approvals" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "render_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "output_checksum" VARCHAR(64) NOT NULL,
    "settings_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "print_preparations_artwork_updated_idx" ON "print_preparations"("workspace_id", "artwork_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "print_preparations_request_key" ON "print_preparations"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "print_preparations_scope_key" ON "print_preparations"("id", "artwork_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_revisions_number_key" ON "print_revisions"("preparation_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "print_revisions_scope_key" ON "print_revisions"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "print_render_links_revision_idx" ON "print_render_links"("revision_id", "purpose", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "print_render_links_job_key" ON "print_render_links"("revision_id", "purpose", "job_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_visual_reviews_revision_id_key" ON "print_visual_reviews"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_visual_reviews_scope_key" ON "print_visual_reviews"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_approvals_revision_id_key" ON "print_approvals"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "print_approvals_scope_key" ON "print_approvals"("revision_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "print_preparations" ADD CONSTRAINT "print_preparations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_preparations" ADD CONSTRAINT "print_preparations_artwork_id_workspace_id_fkey" FOREIGN KEY ("artwork_id", "workspace_id") REFERENCES "artworks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_revisions" ADD CONSTRAINT "print_revisions_preparation_id_artwork_id_workspace_id_fkey" FOREIGN KEY ("preparation_id", "artwork_id", "workspace_id") REFERENCES "print_preparations"("id", "artwork_id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_revisions" ADD CONSTRAINT "print_revisions_input_version_id_artwork_id_workspace_id_fkey" FOREIGN KEY ("input_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_render_links" ADD CONSTRAINT "print_render_links_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "print_revisions"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_render_links" ADD CONSTRAINT "print_render_links_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_render_links" ADD CONSTRAINT "print_render_links_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "render_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_visual_reviews" ADD CONSTRAINT "print_visual_reviews_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "print_revisions"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_visual_reviews" ADD CONSTRAINT "print_visual_reviews_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_approvals" ADD CONSTRAINT "print_approvals_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "print_revisions"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "print_approvals" ADD CONSTRAINT "print_approvals_render_id_workspace_id_fkey" FOREIGN KEY ("render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- PP-014 previews retain their original bounds. Print jobs explicitly carry a
-- different kind, immutable canonical crop and separate private output prefix.
ALTER TABLE "artwork_renders" DROP CONSTRAINT "artwork_renders_state_check";
ALTER TABLE "artwork_renders" ADD CONSTRAINT "artwork_renders_state_check" CHECK (
  "status" IN ('queued','running','completed','failed') AND "attempt_count" >= 0 AND "retry_attempt" BETWEEN 0 AND 3 AND
  jsonb_typeof("settings") = 'object' AND "settings_hash" ~ '^[a-f0-9]{64}$' AND
  ((COALESCE("settings"->>'kind','preview') = 'preview' AND "output_key" LIKE 'artwork-previews/' || "workspace_id" || '/' || "id"::text || '/%') OR
   ("settings"->>'kind' IN ('print-preview','print-full') AND "output_key" LIKE 'artwork-prints/' || "workspace_id" || '/' || "id"::text || '/%')) AND
  (("status" = 'running' AND "lease_id" IS NOT NULL AND "lease_expires_at" IS NOT NULL) OR ("status" <> 'running' AND "lease_id" IS NULL AND "lease_expires_at" IS NULL)) AND
  (("status" = 'completed' AND "output_byte_size" IS NOT NULL AND "output_width" IS NOT NULL AND "output_height" IS NOT NULL AND "output_sha256" IS NOT NULL AND "output_content_type" IS NOT NULL AND "output_byte_size" BETWEEN 1 AND 104857600 AND "output_sha256" ~ '^[a-f0-9]{64}$' AND "completed_at" IS NOT NULL AND "last_error" IS NULL AND
    ((COALESCE("settings"->>'kind','preview') IN ('preview','print-preview') AND "output_width" BETWEEN 1 AND 1600 AND "output_height" BETWEEN 1 AND 1600 AND "output_content_type" = 'image/png') OR
     ("settings"->>'kind' = 'print-full' AND "output_width" > 0 AND "output_height" > 0 AND "output_width"::bigint * "output_height"::bigint <= 200000000 AND "output_content_type" IN ('image/png','image/jpeg')))) OR
   ("status" <> 'completed' AND "output_byte_size" IS NULL AND "output_width" IS NULL AND "output_height" IS NULL AND "output_sha256" IS NULL AND "output_content_type" IS NULL AND "completed_at" IS NULL))
);

ALTER TABLE "print_preparations" ADD CONSTRAINT "print_preparations_values_check" CHECK ("current_revision" > 0 AND "request_fingerprint" ~ '^[a-f0-9]{64}$');
ALTER TABLE "print_revisions" ADD CONSTRAINT "print_revisions_values_check" CHECK (
  "number" > 0 AND "settings_hash" ~ '^[a-f0-9]{64}$' AND jsonb_typeof("settings") = 'object' AND jsonb_typeof("geometry") = 'object' AND
  "settings"->>'kind' = 'print' AND "settings"->>'coordinateSystem' = 'encoded-master-pixels' AND "settings"->>'ppi' = '300' AND
  jsonb_typeof("geometry"->'crop') = 'object' AND jsonb_typeof("geometry"->'trimIssues') = 'array' AND jsonb_typeof("geometry"->'qualityPass') = 'boolean'
);
ALTER TABLE "print_render_links" ADD CONSTRAINT "print_render_links_purpose_check" CHECK ("purpose" IN ('preview','full'));
ALTER TABLE "print_visual_reviews" ADD CONSTRAINT "print_visual_reviews_proof_check" CHECK ("preview_checksum" ~ '^[a-f0-9]{64}$' AND "settings_hash" ~ '^[a-f0-9]{64}$' AND "clipping_confirmed" = true);
ALTER TABLE "print_approvals" ADD CONSTRAINT "print_approvals_proof_check" CHECK ("output_checksum" ~ '^[a-f0-9]{64}$' AND "settings_hash" ~ '^[a-f0-9]{64}$');

CREATE FUNCTION pp_print_preparation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Print preparation history is retained'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.artwork_id,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.artwork_id,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at)
    THEN RAISE EXCEPTION 'Print preparation provenance is immutable'; END IF;
  IF NEW.current_revision < OLD.current_revision OR NEW.current_revision > OLD.current_revision + 1 THEN RAISE EXCEPTION 'Print revisions advance one step'; END IF;
  IF NOT EXISTS (SELECT 1 FROM print_revisions r WHERE r.preparation_id = NEW.id AND r.workspace_id = NEW.workspace_id AND r.number = NEW.current_revision AND r.title = NEW.title)
    THEN RAISE EXCEPTION 'A preparation requires its exact current revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER print_preparation_guard BEFORE UPDATE OR DELETE ON print_preparations FOR EACH ROW EXECUTE FUNCTION pp_print_preparation_guard();

CREATE FUNCTION pp_print_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Print settings revisions are immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM artwork_versions v WHERE v.id = NEW.input_version_id AND v.artwork_id = NEW.artwork_id AND v.workspace_id = NEW.workspace_id AND
    (NEW.geometry->'crop'->>'left')::numeric >= 0 AND (NEW.geometry->'crop'->>'top')::numeric >= 0 AND
    (NEW.geometry->'crop'->>'width')::numeric > 0 AND (NEW.geometry->'crop'->>'height')::numeric > 0 AND
    (NEW.geometry->'crop'->>'left')::numeric + (NEW.geometry->'crop'->>'width')::numeric <= v.width AND
    (NEW.geometry->'crop'->>'top')::numeric + (NEW.geometry->'crop'->>'height')::numeric <= v.height)
    THEN RAISE EXCEPTION 'Print crop must use the exact source pixel grid'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER print_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON print_revisions FOR EACH ROW EXECUTE FUNCTION pp_print_revision_guard();

CREATE FUNCTION pp_print_render_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Print render references are immutable'; END IF;
  IF NEW.purpose = 'preview' AND EXISTS (SELECT 1 FROM print_visual_reviews v WHERE v.revision_id = NEW.revision_id AND v.workspace_id = NEW.workspace_id AND v.render_id <> NEW.render_id)
    THEN RAISE EXCEPTION 'A visual review retains its exact preview render'; END IF;
  IF NEW.purpose = 'full' AND EXISTS (SELECT 1 FROM print_approvals a WHERE a.revision_id = NEW.revision_id AND a.workspace_id = NEW.workspace_id AND a.render_id <> NEW.render_id)
    THEN RAISE EXCEPTION 'An approval retains its exact full print render'; END IF;
  IF NEW.purpose = 'full' AND EXISTS (
    SELECT 1 FROM print_visual_reviews v JOIN artwork_renders proof ON proof.id = v.render_id
    JOIN artwork_renders result ON result.id = NEW.render_id
    WHERE v.revision_id = NEW.revision_id AND v.workspace_id = NEW.workspace_id AND proof.renderer_version <> result.renderer_version
  ) THEN RAISE EXCEPTION 'A full print must use the reviewed preview renderer'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM print_revisions r JOIN artwork_versions v ON v.id = r.input_version_id AND v.workspace_id = r.workspace_id
    JOIN artwork_renders a ON a.id = NEW.render_id AND a.workspace_id = r.workspace_id AND a.input_version_id = r.input_version_id
    JOIN render_job_items i ON i.job_id = NEW.job_id AND i.render_id = a.id AND i.workspace_id = r.workspace_id
    WHERE r.id = NEW.revision_id AND r.workspace_id = NEW.workspace_id AND a.settings->>'kind' = CASE NEW.purpose WHEN 'preview' THEN 'print-preview' ELSE 'print-full' END
      AND a.settings->'print' = r.settings AND a.settings->'crop' = r.geometry->'crop'
      AND a.settings->'source' = jsonb_build_object('width',v.width,'height',v.height)
  ) THEN RAISE EXCEPTION 'Print render must match the exact revision and job'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER print_render_link_guard BEFORE INSERT OR UPDATE OR DELETE ON print_render_links FOR EACH ROW EXECUTE FUNCTION pp_print_render_link_guard();

CREATE FUNCTION pp_print_visual_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Print visual reviews are immutable'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM print_revisions r JOIN print_preparations p ON p.id = r.preparation_id AND p.current_revision = r.number
    JOIN print_render_links l ON l.revision_id = r.id AND l.workspace_id = r.workspace_id AND l.purpose = 'preview' AND l.render_id = NEW.render_id
    JOIN artwork_renders a ON a.id = l.render_id AND a.workspace_id = r.workspace_id
    WHERE r.id = NEW.revision_id AND r.workspace_id = NEW.workspace_id AND r.settings_hash = NEW.settings_hash AND a.status = 'completed' AND a.output_sha256 = NEW.preview_checksum
  ) THEN RAISE EXCEPTION 'Visual review requires the current exact completed preview'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER print_visual_review_guard BEFORE INSERT OR UPDATE OR DELETE ON print_visual_reviews FOR EACH ROW EXECUTE FUNCTION pp_print_visual_review_guard();

CREATE FUNCTION pp_print_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Print approvals are immutable'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM print_revisions r JOIN print_preparations p ON p.id = r.preparation_id AND p.current_revision = r.number
    JOIN workspaces w ON w.id = r.workspace_id AND w.owner_id = NEW.actor_id
    JOIN "user" u ON u.id = NEW.actor_id AND u.role = 'seller' AND u."emailVerified" = true AND u.banned IS NOT TRUE
    JOIN print_visual_reviews review ON review.id = NEW.review_id AND review.revision_id = r.id AND review.workspace_id = r.workspace_id AND review.settings_hash = r.settings_hash AND review.clipping_confirmed = true
    JOIN artwork_renders proof ON proof.id = review.render_id AND proof.status = 'completed' AND proof.output_sha256 = review.preview_checksum
    JOIN print_render_links l ON l.revision_id = r.id AND l.workspace_id = r.workspace_id AND l.purpose = 'full' AND l.render_id = NEW.render_id
    JOIN artwork_renders a ON a.id = l.render_id AND a.workspace_id = r.workspace_id
    WHERE r.id = NEW.revision_id AND r.workspace_id = NEW.workspace_id AND r.settings_hash = NEW.settings_hash AND
      r.geometry->>'qualityPass' = 'true' AND r.geometry->>'outputWithinLimits' = 'true' AND jsonb_array_length(r.geometry->'trimIssues') = 0 AND
      a.status = 'completed' AND a.output_sha256 = NEW.output_checksum AND a.renderer_version = proof.renderer_version
  ) THEN RAISE EXCEPTION 'Print approval requires owner authority, passing preflight, visual review and the exact completed file'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER print_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON print_approvals FOR EACH ROW EXECUTE FUNCTION pp_print_approval_guard();

COMMIT;


