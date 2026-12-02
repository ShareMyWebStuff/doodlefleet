BEGIN;

-- CreateTable
CREATE TABLE "mockup_templates" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "base_asset_id" UUID,
    "overlay_asset_id" UUID,
    "openings" JSONB NOT NULL DEFAULT '[]',
    "request_key" UUID NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mockup_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mockup_assets" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "base_asset_id" UUID,
    "staging_key" VARCHAR(500) NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "filename" VARCHAR(240) NOT NULL,
    "content_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" VARCHAR(64),
    "has_alpha" BOOLEAN,
    "orientation" INTEGER,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "failure_reason" VARCHAR(40),
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "uploader_id" TEXT NOT NULL,
    "uploader_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "mockup_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mockup_tests" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_revision" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "renderer_version" VARCHAR(100) NOT NULL,
    "request_key" UUID NOT NULL,
    "base_asset_id" UUID NOT NULL,
    "overlay_asset_id" UUID,
    "snapshot" JSONB NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'processing',
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "failure_reason" VARCHAR(40),
    "width" INTEGER,
    "height" INTEGER,
    "byte_size" INTEGER,
    "sha256" VARCHAR(64),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "mockup_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mockup_test_artworks" (
    "test_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,

    CONSTRAINT "mockup_test_artworks_pkey" PRIMARY KEY ("test_id","version_id")
);

-- CreateTable
CREATE TABLE "mockup_template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "draft_revision" INTEGER NOT NULL,
    "test_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "base_asset_id" UUID NOT NULL,
    "overlay_asset_id" UUID,
    "openings" JSONB NOT NULL,
    "renderer_version" VARCHAR(100) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mockup_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mockup_templates_library_idx" ON "mockup_templates"("workspace_id", "archived_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_templates_scope_key" ON "mockup_templates"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_templates_request_key" ON "mockup_templates"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_assets_staging_key_key" ON "mockup_assets"("staging_key");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_assets_object_key_key" ON "mockup_assets"("object_key");

-- CreateIndex
CREATE INDEX "mockup_assets_template_created_idx" ON "mockup_assets"("template_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_assets_scope_key" ON "mockup_assets"("id", "template_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_assets_request_key" ON "mockup_assets"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_tests_object_key_key" ON "mockup_tests"("object_key");

-- CreateIndex
CREATE INDEX "mockup_tests_template_revision_idx" ON "mockup_tests"("template_id", "draft_revision", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_tests_scope_key" ON "mockup_tests"("id", "template_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_tests_logical_key" ON "mockup_tests"("template_id", "fingerprint", "renderer_version");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_tests_request_key" ON "mockup_tests"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_template_versions_test_id_key" ON "mockup_template_versions"("test_id");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_template_versions_number_key" ON "mockup_template_versions"("template_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "mockup_template_versions_test_scope_key" ON "mockup_template_versions"("test_id", "template_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "mockup_templates" ADD CONSTRAINT "mockup_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_assets" ADD CONSTRAINT "mockup_assets_template_id_workspace_id_fkey" FOREIGN KEY ("template_id", "workspace_id") REFERENCES "mockup_templates"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_assets" ADD CONSTRAINT "mockup_assets_base_asset_id_template_id_workspace_id_fkey" FOREIGN KEY ("base_asset_id", "template_id", "workspace_id") REFERENCES "mockup_assets"("id", "template_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_tests" ADD CONSTRAINT "mockup_tests_template_id_workspace_id_fkey" FOREIGN KEY ("template_id", "workspace_id") REFERENCES "mockup_templates"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_tests" ADD CONSTRAINT "mockup_tests_base_asset_id_template_id_workspace_id_fkey" FOREIGN KEY ("base_asset_id", "template_id", "workspace_id") REFERENCES "mockup_assets"("id", "template_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_tests" ADD CONSTRAINT "mockup_tests_overlay_asset_id_template_id_workspace_id_fkey" FOREIGN KEY ("overlay_asset_id", "template_id", "workspace_id") REFERENCES "mockup_assets"("id", "template_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_test_artworks" ADD CONSTRAINT "mockup_test_artworks_test_id_template_id_workspace_id_fkey" FOREIGN KEY ("test_id", "template_id", "workspace_id") REFERENCES "mockup_tests"("id", "template_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_test_artworks" ADD CONSTRAINT "mockup_test_artworks_version_id_artwork_id_workspace_id_fkey" FOREIGN KEY ("version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_template_versions" ADD CONSTRAINT "mockup_template_versions_template_id_workspace_id_fkey" FOREIGN KEY ("template_id", "workspace_id") REFERENCES "mockup_templates"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mockup_template_versions" ADD CONSTRAINT "mockup_template_versions_test_id_template_id_workspace_id_fkey" FOREIGN KEY ("test_id", "template_id", "workspace_id") REFERENCES "mockup_tests"("id", "template_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


ALTER TABLE mockup_templates ADD CONSTRAINT mockup_templates_values_check CHECK (
  revision > 0 AND length(trim(name)) > 0 AND jsonb_typeof(openings) = 'array' AND jsonb_array_length(openings) <= 10
);
ALTER TABLE mockup_assets ADD CONSTRAINT mockup_assets_values_check CHECK (
  kind IN ('base','overlay') AND status IN ('pending','processing','failed','completed') AND
  content_type IN ('image/png','image/jpeg') AND byte_size BETWEEN 1 AND 104857600 AND
  ((kind = 'base' AND base_asset_id IS NULL) OR (kind = 'overlay' AND base_asset_id IS NOT NULL AND content_type = 'image/png')) AND
  staging_key LIKE 'artwork-staging/' || workspace_id || '/' || template_id::text || '/%' AND
  object_key LIKE 'mockup-sources/' || workspace_id || '/' || template_id::text || '/' || id::text || '/%' AND
  ((status = 'processing' AND operation_id IS NOT NULL AND operation_expires_at IS NOT NULL) OR (status <> 'processing' AND operation_id IS NULL AND operation_expires_at IS NULL)) AND
  ((status = 'completed' AND completed_at IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND sha256 IS NOT NULL AND orientation IS NOT NULL AND width > 0 AND height > 0 AND width::bigint * height::bigint <= 100000000 AND sha256 ~ '^[a-f0-9]{64}$' AND has_alpha IS NOT NULL AND orientation BETWEEN 1 AND 8 AND (kind <> 'overlay' OR has_alpha)) OR
   (status <> 'completed' AND completed_at IS NULL AND width IS NULL AND height IS NULL AND sha256 IS NULL AND has_alpha IS NULL AND orientation IS NULL))
);
ALTER TABLE mockup_tests ADD CONSTRAINT mockup_tests_values_check CHECK (
  draft_revision > 0 AND status IN ('processing','failed','completed') AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(snapshot) = 'object' AND
  object_key LIKE 'mockup-previews/' || workspace_id || '/' || template_id::text || '/' || id::text || '/%' AND
  ((status = 'processing' AND operation_id IS NOT NULL AND operation_expires_at IS NOT NULL) OR (status <> 'processing' AND operation_id IS NULL AND operation_expires_at IS NULL)) AND
  ((status = 'completed' AND completed_at IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND byte_size IS NOT NULL AND sha256 IS NOT NULL AND width BETWEEN 1 AND 1600 AND height BETWEEN 1 AND 1600 AND byte_size BETWEEN 1 AND 16777216 AND sha256 ~ '^[a-f0-9]{64}$') OR
   (status <> 'completed' AND completed_at IS NULL AND width IS NULL AND height IS NULL AND byte_size IS NULL AND sha256 IS NULL))
);
ALTER TABLE mockup_template_versions ADD CONSTRAINT mockup_template_versions_values_check CHECK (
  number > 0 AND draft_revision > 0 AND length(trim(name)) > 0 AND jsonb_typeof(openings) = 'array' AND jsonb_array_length(openings) BETWEEN 1 AND 10
);

CREATE FUNCTION pp_mockup_template_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Mockup template history is retained'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id,NEW.workspace_id,NEW.request_key,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.request_key,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Mockup template ownership and creation are immutable'; END IF;
    IF OLD.archived_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Archived mockup template is retained unchanged'; END IF;
    IF ROW(NEW.name,NEW.base_asset_id,NEW.overlay_asset_id,NEW.openings,NEW.archived_at) IS DISTINCT FROM ROW(OLD.name,OLD.base_asset_id,OLD.overlay_asset_id,OLD.openings,OLD.archived_at) THEN
      IF NEW.revision <> OLD.revision + 1 THEN RAISE EXCEPTION 'Mockup edit must increment the draft revision'; END IF;
    ELSIF NEW.revision <> OLD.revision THEN RAISE EXCEPTION 'Unchanged mockup draft cannot change revision'; END IF;
  END IF;
  IF NEW.base_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mockup_assets a WHERE a.id = NEW.base_asset_id AND a.template_id = NEW.id AND a.workspace_id = NEW.workspace_id AND a.kind = 'base' AND a.status = 'completed') THEN RAISE EXCEPTION 'Mockup draft needs its own completed room source'; END IF;
  IF NEW.overlay_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mockup_assets a JOIN mockup_assets b ON b.id = NEW.base_asset_id WHERE a.id = NEW.overlay_asset_id AND a.template_id = NEW.id AND a.workspace_id = NEW.workspace_id AND a.kind = 'overlay' AND a.status = 'completed' AND a.width = b.width AND a.height = b.height) THEN RAISE EXCEPTION 'Mockup overlay must match this room canvas'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mockup_template_guard BEFORE INSERT OR UPDATE OR DELETE ON mockup_templates FOR EACH ROW EXECUTE FUNCTION pp_mockup_template_guard();

CREATE FUNCTION pp_mockup_asset_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Mockup source provenance is retained'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed mockup sources are immutable'; END IF;
    IF ROW(NEW.id,NEW.template_id,NEW.workspace_id,NEW.request_key,NEW.kind,NEW.base_asset_id,NEW.staging_key,NEW.object_key,NEW.filename,NEW.content_type,NEW.byte_size,NEW.uploader_id,NEW.uploader_name,NEW.created_at,NEW.expires_at) IS DISTINCT FROM ROW(OLD.id,OLD.template_id,OLD.workspace_id,OLD.request_key,OLD.kind,OLD.base_asset_id,OLD.staging_key,OLD.object_key,OLD.filename,OLD.content_type,OLD.byte_size,OLD.uploader_id,OLD.uploader_name,OLD.created_at,OLD.expires_at) THEN RAISE EXCEPTION 'Mockup upload context is immutable'; END IF;
  END IF;
  IF NEW.kind = 'overlay' AND NOT EXISTS (SELECT 1 FROM mockup_assets b WHERE b.id = NEW.base_asset_id AND b.template_id = NEW.template_id AND b.workspace_id = NEW.workspace_id AND b.kind = 'base' AND b.status = 'completed' AND (NEW.status <> 'completed' OR (b.width = NEW.width AND b.height = NEW.height))) THEN RAISE EXCEPTION 'Overlay requires its own completed and aligned room source'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mockup_asset_guard BEFORE INSERT OR UPDATE OR DELETE ON mockup_assets FOR EACH ROW EXECUTE FUNCTION pp_mockup_asset_guard();

CREATE FUNCTION pp_mockup_test_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Mockup test history is retained'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed mockup test is immutable'; END IF;
    IF ROW(NEW.id,NEW.template_id,NEW.workspace_id,NEW.draft_revision,NEW.fingerprint,NEW.renderer_version,NEW.request_key,NEW.base_asset_id,NEW.overlay_asset_id,NEW.snapshot,NEW.object_key,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.template_id,OLD.workspace_id,OLD.draft_revision,OLD.fingerprint,OLD.renderer_version,OLD.request_key,OLD.base_asset_id,OLD.overlay_asset_id,OLD.snapshot,OLD.object_key,OLD.actor_id,OLD.actor_name,OLD.created_at) THEN RAISE EXCEPTION 'Mockup test input snapshot is immutable'; END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.status = 'completed' THEN
    IF NOT EXISTS (SELECT 1 FROM mockup_templates t WHERE t.id = NEW.template_id AND t.workspace_id = NEW.workspace_id AND t.archived_at IS NULL AND t.revision = NEW.draft_revision AND t.base_asset_id = NEW.base_asset_id AND t.overlay_asset_id IS NOT DISTINCT FROM NEW.overlay_asset_id AND t.name = NEW.snapshot->>'name' AND t.openings = NEW.snapshot->'openings' AND NEW.snapshot->>'baseAssetId' = NEW.base_asset_id::text AND (NEW.snapshot->>'overlayAssetId') IS NOT DISTINCT FROM NEW.overlay_asset_id::text) THEN RAISE EXCEPTION 'Mockup test must match the exact current draft'; END IF;
    IF NOT EXISTS (SELECT 1 FROM mockup_assets b WHERE b.id = NEW.base_asset_id AND b.template_id = NEW.template_id AND b.workspace_id = NEW.workspace_id AND b.kind = 'base' AND b.status = 'completed') THEN RAISE EXCEPTION 'Mockup test needs a completed room source'; END IF;
    IF jsonb_array_length(NEW.snapshot->'openings') NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Mockup test requires one to ten openings'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mockup_test_guard BEFORE INSERT OR UPDATE OR DELETE ON mockup_tests FOR EACH ROW EXECUTE FUNCTION pp_mockup_test_guard();

CREATE FUNCTION pp_mockup_test_artwork_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Mockup artwork version references are immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM mockup_tests t WHERE t.id = NEW.test_id AND t.template_id = NEW.template_id AND t.workspace_id = NEW.workspace_id AND t.status = 'processing' AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.snapshot->'openings') opening WHERE opening->'placement'->>'kind' = 'artwork' AND opening->'placement'->>'versionId' = NEW.version_id::text)) THEN RAISE EXCEPTION 'Artwork reference must belong to this placement snapshot'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mockup_test_artwork_guard BEFORE INSERT OR UPDATE OR DELETE ON mockup_test_artworks FOR EACH ROW EXECUTE FUNCTION pp_mockup_test_artwork_guard();

CREATE FUNCTION pp_mockup_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Saved mockup template versions are immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM mockup_tests p JOIN mockup_templates t ON t.id = p.template_id AND t.workspace_id = p.workspace_id WHERE p.id = NEW.test_id AND p.template_id = NEW.template_id AND p.workspace_id = NEW.workspace_id AND p.status = 'completed' AND p.draft_revision = NEW.draft_revision AND p.renderer_version = NEW.renderer_version AND p.base_asset_id = NEW.base_asset_id AND p.overlay_asset_id IS NOT DISTINCT FROM NEW.overlay_asset_id AND p.snapshot->>'name' = NEW.name AND p.snapshot->'openings' = NEW.openings AND t.archived_at IS NULL AND t.revision = NEW.draft_revision) THEN RAISE EXCEPTION 'Saved template requires its exact successful placement test'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mockup_version_guard BEFORE INSERT OR UPDATE OR DELETE ON mockup_template_versions FOR EACH ROW EXECUTE FUNCTION pp_mockup_version_guard();

COMMIT;
