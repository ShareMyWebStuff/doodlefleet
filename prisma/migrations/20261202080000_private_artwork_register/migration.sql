BEGIN;

-- CreateTable
CREATE TABLE "artworks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artworks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_uploads" (
    "id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "staging_key" VARCHAR(500) NOT NULL,
    "final_key" VARCHAR(500) NOT NULL,
    "filename" VARCHAR(240) NOT NULL,
    "content_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "uploader_name" TEXT NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "failure_reason" VARCHAR(40),
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "artwork_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_versions" (
    "id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "upload_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "filename" VARCHAR(240) NOT NULL,
    "content_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "has_alpha" BOOLEAN NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "uploader_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artwork_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_rights_revisions" (
    "id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "content" JSONB NOT NULL,
    "brief_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artwork_rights_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "artworks_workspace_updated_idx" ON "artworks"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "artworks_scope_key" ON "artworks"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_uploads_version_id_key" ON "artwork_uploads"("version_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_uploads_staging_key_key" ON "artwork_uploads"("staging_key");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_uploads_final_key_key" ON "artwork_uploads"("final_key");

-- CreateIndex
CREATE INDEX "artwork_uploads_artwork_created_idx" ON "artwork_uploads"("artwork_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_uploads_request_key" ON "artwork_uploads"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_uploads_scope_key" ON "artwork_uploads"("id", "artwork_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_versions_upload_id_key" ON "artwork_versions"("upload_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_versions_object_key_key" ON "artwork_versions"("object_key");

-- CreateIndex
CREATE INDEX "artwork_versions_workspace_created_idx" ON "artwork_versions"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_versions_number_key" ON "artwork_versions"("artwork_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_versions_upload_scope_key" ON "artwork_versions"("upload_id", "artwork_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_versions_scope_key" ON "artwork_versions"("id", "artwork_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_rights_revision_key" ON "artwork_rights_revisions"("version_id", "revision");

-- AddForeignKey
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_uploads" ADD CONSTRAINT "artwork_uploads_artwork_id_workspace_id_fkey" FOREIGN KEY ("artwork_id", "workspace_id") REFERENCES "artworks"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_versions" ADD CONSTRAINT "artwork_versions_artwork_id_workspace_id_fkey" FOREIGN KEY ("artwork_id", "workspace_id") REFERENCES "artworks"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_versions" ADD CONSTRAINT "artwork_versions_upload_id_artwork_id_workspace_id_fkey" FOREIGN KEY ("upload_id", "artwork_id", "workspace_id") REFERENCES "artwork_uploads"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_rights_revisions" ADD CONSTRAINT "artwork_rights_revisions_version_id_artwork_id_workspace_i_fkey" FOREIGN KEY ("version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "artwork_rights_revisions" ADD CONSTRAINT "artwork_rights_revisions_brief_id_workspace_id_fkey" FOREIGN KEY ("brief_id", "workspace_id") REFERENCES "brand_briefs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "artwork_uploads" ADD CONSTRAINT "artwork_uploads_values_check" CHECK (
  "status" IN ('pending','processing','failed','completed') AND
  "content_type" IN ('image/png','image/jpeg') AND "byte_size" BETWEEN 1 AND 104857600 AND
  "staging_key" LIKE 'artwork-staging/' || "workspace_id" || '/' || "artwork_id" || '/%' AND
  "final_key" LIKE 'artwork-versions/' || "workspace_id" || '/' || "artwork_id" || '/' || "version_id"::text || '/%' AND
  (("status" = 'processing' AND "operation_id" IS NOT NULL AND "operation_expires_at" IS NOT NULL) OR ("status" <> 'processing' AND "operation_id" IS NULL AND "operation_expires_at" IS NULL)) AND
  (("status" = 'completed' AND "completed_at" IS NOT NULL) OR ("status" <> 'completed' AND "completed_at" IS NULL))
);
ALTER TABLE "artwork_versions" ADD CONSTRAINT "artwork_versions_metadata_check" CHECK (
  "number" > 0 AND "content_type" IN ('image/png','image/jpeg') AND "byte_size" BETWEEN 1 AND 104857600 AND
  "width" > 0 AND "height" > 0 AND "width"::bigint * "height"::bigint <= 100000000 AND "sha256" ~ '^[a-f0-9]{64}$'
);
ALTER TABLE "artwork_rights_revisions" ADD CONSTRAINT "artwork_rights_values_check" CHECK (
  "revision" > 0 AND "status" IN ('draft','reviewed') AND jsonb_typeof("content") = 'object' AND
  ("status" <> 'reviewed' OR (
    length(trim(COALESCE("content"->>'holder',''))) > 0 AND
    length(trim(COALESCE("content"->>'basis',''))) > 0 AND
    length(trim(COALESCE("content"->>'permittedUses',''))) > 0 AND
    length(trim(COALESCE("content"->>'exclusivity',''))) > 0 AND
    length(trim(COALESCE("content"->>'merchantInvolvement',''))) > 0 AND
    length(trim(COALESCE("content"->>'aiDisclosure',''))) > 0 AND
    length(trim(COALESCE("content"->>'productionDisclosure',''))) > 0
  ))
);

CREATE FUNCTION pp_artwork_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Artwork upload provenance is retained'; END IF;
  IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed artwork upload is immutable'; END IF;
  IF ROW(NEW.id,NEW.artwork_id,NEW.workspace_id,NEW.request_key,NEW.version_id,NEW.staging_key,NEW.final_key,NEW.filename,NEW.content_type,NEW.byte_size,NEW.uploader_id,NEW.uploader_name,NEW.created_at,NEW.expires_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.artwork_id,OLD.workspace_id,OLD.request_key,OLD.version_id,OLD.staging_key,OLD.final_key,OLD.filename,OLD.content_type,OLD.byte_size,OLD.uploader_id,OLD.uploader_name,OLD.created_at,OLD.expires_at)
    THEN RAISE EXCEPTION 'Artwork upload context is immutable'; END IF;
  IF NEW.status = 'completed' AND NOT EXISTS (SELECT 1 FROM artwork_versions v WHERE v.id = NEW.version_id AND v.upload_id = NEW.id AND v.artwork_id = NEW.artwork_id AND v.workspace_id = NEW.workspace_id)
    THEN RAISE EXCEPTION 'Completed upload requires an exact retained version'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER artwork_upload_guard BEFORE UPDATE OR DELETE ON artwork_uploads FOR EACH ROW EXECUTE FUNCTION pp_artwork_upload_guard();

CREATE FUNCTION pp_artwork_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Completed artwork versions are immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM artwork_uploads u WHERE u.id = NEW.upload_id AND u.version_id = NEW.id AND u.artwork_id = NEW.artwork_id AND u.workspace_id = NEW.workspace_id AND u.status = 'processing' AND u.final_key = NEW.object_key AND u.filename = NEW.filename AND u.content_type = NEW.content_type AND u.byte_size = NEW.byte_size AND u.uploader_id = NEW.uploader_id AND u.uploader_name = NEW.uploader_name)
    THEN RAISE EXCEPTION 'Artwork version must match its claimed upload'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER artwork_version_guard BEFORE INSERT OR UPDATE OR DELETE ON artwork_versions FOR EACH ROW EXECUTE FUNCTION pp_artwork_version_guard();

CREATE FUNCTION pp_artwork_rights_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Artwork rights history is immutable'; END IF;
  IF NEW.status = 'reviewed' AND NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.id = NEW.workspace_id AND w.owner_id = NEW.actor_id)
    THEN RAISE EXCEPTION 'Only the workspace owner records a rights review'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER artwork_rights_guard BEFORE INSERT OR UPDATE OR DELETE ON artwork_rights_revisions FOR EACH ROW EXECUTE FUNCTION pp_artwork_rights_guard();

COMMIT;

