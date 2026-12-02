BEGIN;
-- CreateTable
CREATE TABLE "media_packs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "channel" VARCHAR(16) NOT NULL DEFAULT 'etsy',
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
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

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_pack_items" (
    "id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pack_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_pack_revisions" (
    "id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "hero_id" UUID,
    "requirements" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "inherited_hero_review_id" UUID,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pack_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_pack_revision_items" (
    "revision_id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "alt_text" VARCHAR(1000) NOT NULL DEFAULT '',
    "scene_revision_id" UUID,
    "asset_id" UUID,
    "source_checksum" VARCHAR(64) NOT NULL,

    CONSTRAINT "media_pack_revision_items_pkey" PRIMARY KEY ("revision_id","item_id")
);

-- CreateTable
CREATE TABLE "media_hero_reviews" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "source_fingerprint" VARCHAR(64) NOT NULL,
    "source_checksum" VARCHAR(64) NOT NULL,
    "finished_example_confirmed" BOOLEAN NOT NULL,
    "notes" VARCHAR(2000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_hero_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_pack_versions" (
    "id" UUID NOT NULL,
    "pack_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "revision_id" UUID NOT NULL,
    "hero_review_id" UUID,
    "manifest" JSONB NOT NULL,
    "manifest_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pack_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "media_packs_workspace_updated_idx" ON "media_packs"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_packs_scope_key" ON "media_packs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_packs_destination_key" ON "media_packs"("workspace_id", "listing_id", "shop_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "media_packs_request_key" ON "media_packs"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_staging_key_key" ON "media_assets"("staging_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_object_key_key" ON "media_assets"("object_key");

-- CreateIndex
CREATE INDEX "media_assets_pack_created_idx" ON "media_assets"("pack_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_scope_key" ON "media_assets"("id", "pack_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_request_key" ON "media_assets"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_items_scope_key" ON "media_pack_items"("id", "pack_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_revisions_number_key" ON "media_pack_revisions"("pack_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_revisions_scope_key" ON "media_pack_revisions"("id", "pack_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_revision_items_position_key" ON "media_pack_revision_items"("revision_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_hero_reviews_revision_id_key" ON "media_hero_reviews"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_hero_reviews_scope_key" ON "media_hero_reviews"("id", "pack_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_hero_reviews_revision_scope_key" ON "media_hero_reviews"("revision_id", "pack_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_versions_revision_id_key" ON "media_pack_versions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_versions_number_key" ON "media_pack_versions"("pack_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_versions_revision_scope_key" ON "media_pack_versions"("revision_id", "pack_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "media_packs" ADD CONSTRAINT "media_packs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_packs" ADD CONSTRAINT "media_packs_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_packs" ADD CONSTRAINT "media_packs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_pack_id_workspace_id_fkey" FOREIGN KEY ("pack_id", "workspace_id") REFERENCES "media_packs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_items" ADD CONSTRAINT "media_pack_items_pack_id_workspace_id_fkey" FOREIGN KEY ("pack_id", "workspace_id") REFERENCES "media_packs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revisions" ADD CONSTRAINT "media_pack_revisions_pack_id_workspace_id_fkey" FOREIGN KEY ("pack_id", "workspace_id") REFERENCES "media_packs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revisions" ADD CONSTRAINT "media_pack_revisions_inherited_hero_review_id_pack_id_work_fkey" FOREIGN KEY ("inherited_hero_review_id", "pack_id", "workspace_id") REFERENCES "media_hero_reviews"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revision_items" ADD CONSTRAINT "media_pack_revision_items_revision_id_pack_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "pack_id", "workspace_id") REFERENCES "media_pack_revisions"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revision_items" ADD CONSTRAINT "media_pack_revision_items_item_id_pack_id_workspace_id_fkey" FOREIGN KEY ("item_id", "pack_id", "workspace_id") REFERENCES "media_pack_items"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revision_items" ADD CONSTRAINT "media_pack_revision_items_scene_revision_id_workspace_id_fkey" FOREIGN KEY ("scene_revision_id", "workspace_id") REFERENCES "scene_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_revision_items" ADD CONSTRAINT "media_pack_revision_items_asset_id_pack_id_workspace_id_fkey" FOREIGN KEY ("asset_id", "pack_id", "workspace_id") REFERENCES "media_assets"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_hero_reviews" ADD CONSTRAINT "media_hero_reviews_pack_id_workspace_id_fkey" FOREIGN KEY ("pack_id", "workspace_id") REFERENCES "media_packs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_hero_reviews" ADD CONSTRAINT "media_hero_reviews_item_id_pack_id_workspace_id_fkey" FOREIGN KEY ("item_id", "pack_id", "workspace_id") REFERENCES "media_pack_items"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_hero_reviews" ADD CONSTRAINT "media_hero_reviews_revision_id_pack_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "pack_id", "workspace_id") REFERENCES "media_pack_revisions"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_versions" ADD CONSTRAINT "media_pack_versions_pack_id_workspace_id_fkey" FOREIGN KEY ("pack_id", "workspace_id") REFERENCES "media_packs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_versions" ADD CONSTRAINT "media_pack_versions_revision_id_pack_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "pack_id", "workspace_id") REFERENCES "media_pack_revisions"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "media_pack_versions" ADD CONSTRAINT "media_pack_versions_hero_review_id_pack_id_workspace_id_fkey" FOREIGN KEY ("hero_review_id", "pack_id", "workspace_id") REFERENCES "media_hero_reviews"("id", "pack_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE media_packs ADD CONSTRAINT media_packs_values_check CHECK (channel = 'etsy' AND current_revision > 0 AND request_fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE media_assets ADD CONSTRAINT media_assets_values_check CHECK (
  status IN ('pending','processing','failed','completed') AND content_type IN ('image/png','image/jpeg') AND byte_size BETWEEN 1 AND 104857600 AND
  staging_key LIKE 'artwork-staging/' || workspace_id || '/' || pack_id::text || '/%' AND
  object_key LIKE 'listing-media/' || workspace_id || '/' || pack_id::text || '/' || id::text || '/%' AND
  ((status = 'processing' AND operation_id IS NOT NULL AND operation_expires_at IS NOT NULL) OR (status <> 'processing' AND operation_id IS NULL AND operation_expires_at IS NULL)) AND
  ((status = 'completed' AND completed_at IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND sha256 IS NOT NULL AND has_alpha IS NOT NULL AND orientation IS NOT NULL AND width > 0 AND height > 0 AND width::bigint * height::bigint <= 100000000 AND sha256 ~ '^[a-f0-9]{64}$' AND orientation BETWEEN 1 AND 8) OR
   (status <> 'completed' AND completed_at IS NULL AND width IS NULL AND height IS NULL AND sha256 IS NULL AND has_alpha IS NULL AND orientation IS NULL))
);
ALTER TABLE media_pack_revisions ADD CONSTRAINT media_pack_revisions_values_check CHECK (COALESCE((
  number > 0 AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(requirements) = 'object' AND
  jsonb_typeof(requirements->'framed') = 'boolean' AND jsonb_typeof(requirements->'personalised') = 'boolean' AND
  jsonb_typeof(requirements->'requireSizeGuide') = 'boolean' AND jsonb_typeof(requirements->'requireContentsGuide') = 'boolean' AND jsonb_typeof(requirements->'requireFrameGuide') = 'boolean' AND
  (requirements->>'framed' = 'false' OR requirements->>'requireSizeGuide' = 'true')
), false));
ALTER TABLE media_pack_revision_items ADD CONSTRAINT media_pack_revision_items_values_check CHECK (
  position BETWEEN 1 AND 20 AND source_checksum ~ '^[a-f0-9]{64}$' AND
  ((kind = 'scene' AND scene_revision_id IS NOT NULL AND asset_id IS NULL) OR
   (kind IN ('detail','option','size-guide','contents-guide','frame-guide') AND asset_id IS NOT NULL AND scene_revision_id IS NULL))
);
ALTER TABLE media_hero_reviews ADD CONSTRAINT media_hero_reviews_values_check CHECK (source_fingerprint ~ '^[a-f0-9]{64}$' AND source_checksum ~ '^[a-f0-9]{64}$' AND finished_example_confirmed);
ALTER TABLE media_pack_versions ADD CONSTRAINT media_pack_versions_values_check CHECK (number > 0 AND manifest_hash ~ '^[a-f0-9]{64}$' AND jsonb_typeof(manifest) = 'object');

CREATE FUNCTION pp_media_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Gallery revisions, source references, reviews and approved versions are retained unchanged';
END $$;
CREATE TRIGGER media_pack_items_immutable BEFORE UPDATE OR DELETE ON media_pack_items FOR EACH ROW EXECUTE FUNCTION pp_media_immutable_guard();
CREATE TRIGGER media_pack_revisions_immutable BEFORE UPDATE OR DELETE ON media_pack_revisions FOR EACH ROW EXECUTE FUNCTION pp_media_immutable_guard();
CREATE TRIGGER media_pack_revision_items_immutable BEFORE UPDATE OR DELETE ON media_pack_revision_items FOR EACH ROW EXECUTE FUNCTION pp_media_immutable_guard();
CREATE TRIGGER media_hero_reviews_immutable BEFORE UPDATE OR DELETE ON media_hero_reviews FOR EACH ROW EXECUTE FUNCTION pp_media_immutable_guard();
CREATE TRIGGER media_pack_versions_immutable BEFORE UPDATE OR DELETE ON media_pack_versions FOR EACH ROW EXECUTE FUNCTION pp_media_immutable_guard();

CREATE FUNCTION pp_media_pack_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Listing gallery history is retained'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.shop_id,NEW.channel,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.shop_id,OLD.channel,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Media pack destination and creation are immutable'; END IF;
  IF NEW.current_revision <> OLD.current_revision + 1 OR NOT EXISTS (SELECT 1 FROM media_pack_revisions r WHERE r.pack_id = NEW.id AND r.workspace_id = NEW.workspace_id AND r.number = NEW.current_revision) THEN RAISE EXCEPTION 'A media edit must advance to its exact next immutable revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_packs_guard BEFORE UPDATE OR DELETE ON media_packs FOR EACH ROW EXECUTE FUNCTION pp_media_pack_guard();

CREATE FUNCTION pp_media_asset_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Uploaded gallery source history is retained'; END IF;
  IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed gallery source bytes are immutable'; END IF;
  IF ROW(NEW.id,NEW.pack_id,NEW.workspace_id,NEW.request_key,NEW.staging_key,NEW.object_key,NEW.filename,NEW.content_type,NEW.byte_size,NEW.uploader_id,NEW.uploader_name,NEW.expires_at,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.pack_id,OLD.workspace_id,OLD.request_key,OLD.staging_key,OLD.object_key,OLD.filename,OLD.content_type,OLD.byte_size,OLD.uploader_id,OLD.uploader_name,OLD.expires_at,OLD.created_at) THEN RAISE EXCEPTION 'Gallery upload context is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_assets_guard BEFORE UPDATE OR DELETE ON media_assets FOR EACH ROW EXECUTE FUNCTION pp_media_asset_guard();

CREATE FUNCTION pp_media_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM media_packs p WHERE p.id = NEW.pack_id AND p.workspace_id = NEW.workspace_id AND ((NEW.number = 1 AND p.current_revision = 1 AND NEW.inherited_hero_review_id IS NULL) OR NEW.number = p.current_revision + 1)) THEN RAISE EXCEPTION 'Gallery revision must belong to its exact next workspace pack revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_pack_revisions_guard BEFORE INSERT ON media_pack_revisions FOR EACH ROW EXECUTE FUNCTION pp_media_revision_guard();

CREATE FUNCTION pp_media_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'scene' THEN
    IF NOT EXISTS (SELECT 1 FROM scene_revisions s JOIN scene_decisions d ON d.revision_id = s.id AND d.workspace_id = s.workspace_id JOIN artwork_renders r ON r.id = s.render_id AND r.workspace_id = s.workspace_id WHERE s.id = NEW.scene_revision_id AND s.workspace_id = NEW.workspace_id AND d.decision = 'approved' AND d.output_checksum = NEW.source_checksum AND d.settings_hash = s.settings_hash AND r.status = 'completed' AND r.output_sha256 = NEW.source_checksum AND r.output_content_type = 'image/png') THEN RAISE EXCEPTION 'Gallery scenes require an exact approved same-workspace scene output'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM media_assets a WHERE a.id = NEW.asset_id AND a.pack_id = NEW.pack_id AND a.workspace_id = NEW.workspace_id AND a.status = 'completed' AND a.sha256 = NEW.source_checksum) THEN RAISE EXCEPTION 'Supporting gallery images require their own completed private upload'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_pack_revision_items_guard BEFORE INSERT ON media_pack_revision_items FOR EACH ROW EXECUTE FUNCTION pp_media_source_guard();

-- The revision is inserted before its ordered joins. Deferred validation lets
-- the transaction build the draft, then rejects gaps, a foreign hero or a
-- carried review after any hero/source switch (including A -> B -> A).
CREATE FUNCTION pp_media_revision_complete_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  revision media_pack_revisions%ROWTYPE;
  previous media_pack_revisions%ROWTYPE;
  item_count integer;
  proof_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'media_pack_revisions' THEN SELECT * INTO revision FROM media_pack_revisions WHERE id = NEW.id;
  ELSE SELECT * INTO revision FROM media_pack_revisions WHERE id = NEW.revision_id; END IF;
  SELECT count(*) INTO item_count FROM media_pack_revision_items i WHERE i.revision_id = revision.id;
  IF item_count > 20 OR (item_count > 0 AND (SELECT max(position) FROM media_pack_revision_items WHERE revision_id = revision.id) <> item_count) THEN RAISE EXCEPTION 'Gallery display order must be contiguous and bounded'; END IF;
  IF revision.hero_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_pack_revision_items i WHERE i.revision_id = revision.id AND i.item_id = revision.hero_id AND i.position = 1) THEN RAISE EXCEPTION 'The selected hero must be first in this exact gallery revision'; END IF;
  IF revision.inherited_hero_review_id IS NOT NULL THEN
    SELECT * INTO previous FROM media_pack_revisions WHERE pack_id = revision.pack_id AND number = revision.number - 1;
    SELECT COALESCE(r.id,previous.inherited_hero_review_id) INTO proof_id FROM (SELECT 1) anchor LEFT JOIN media_hero_reviews r ON r.revision_id = previous.id;
    IF previous.id IS NULL OR revision.hero_id IS NULL OR previous.hero_id IS DISTINCT FROM revision.hero_id OR proof_id IS DISTINCT FROM revision.inherited_hero_review_id OR NOT EXISTS (SELECT 1 FROM media_pack_revision_items a JOIN media_pack_revision_items b ON b.item_id = a.item_id WHERE a.revision_id = previous.id AND b.revision_id = revision.id AND a.item_id = revision.hero_id AND a.source_checksum = b.source_checksum AND a.scene_revision_id IS NOT DISTINCT FROM b.scene_revision_id AND a.asset_id IS NOT DISTINCT FROM b.asset_id) THEN RAISE EXCEPTION 'A hero review carries only across an unchanged immediately previous hero and source'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER media_pack_revisions_complete AFTER INSERT ON media_pack_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_media_revision_complete_guard();
CREATE CONSTRAINT TRIGGER media_pack_revision_items_complete AFTER INSERT ON media_pack_revision_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_media_revision_complete_guard();

CREATE FUNCTION pp_media_hero_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM media_pack_revisions v JOIN media_packs p ON p.id = v.pack_id AND p.workspace_id = v.workspace_id JOIN media_pack_revision_items i ON i.revision_id = v.id AND i.item_id = v.hero_id JOIN workspaces w ON w.id = p.workspace_id JOIN "user" actor ON actor.id = NEW.actor_id WHERE v.id = NEW.revision_id AND v.pack_id = NEW.pack_id AND v.workspace_id = NEW.workspace_id AND p.current_revision = v.number AND v.hero_id = NEW.item_id AND i.source_checksum = NEW.source_checksum AND actor.id = w.owner_id AND actor.role = 'seller' AND actor."emailVerified" = true AND actor.banned = false) THEN RAISE EXCEPTION 'Only the verified workspace owner can review the current exact finished-example hero'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_hero_reviews_guard BEFORE INSERT ON media_hero_reviews FOR EACH ROW EXECUTE FUNCTION pp_media_hero_review_guard();

CREATE FUNCTION pp_media_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  revision media_pack_revisions%ROWTYPE;
  pack media_packs%ROWTYPE;
  gallery_item jsonb;
  stored_item media_pack_revision_items%ROWTYPE;
  ordinal bigint;
  selected_review uuid;
BEGIN
  SELECT * INTO revision FROM media_pack_revisions WHERE id = NEW.revision_id AND pack_id = NEW.pack_id AND workspace_id = NEW.workspace_id;
  SELECT * INTO pack FROM media_packs WHERE id = NEW.pack_id AND workspace_id = NEW.workspace_id;
  IF revision.id IS NULL OR pack.current_revision IS DISTINCT FROM revision.number OR revision.hero_id IS NULL OR NEW.number <> COALESCE((SELECT max(number) FROM media_pack_versions WHERE pack_id = NEW.pack_id),0) + 1 THEN RAISE EXCEPTION 'Approval requires the current complete gallery and its next approved version'; END IF;
  IF NOT EXISTS (SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id = NEW.actor_id WHERE w.id = NEW.workspace_id AND actor.id = w.owner_id AND actor.role = 'seller' AND actor."emailVerified" = true AND actor.banned = false) THEN RAISE EXCEPTION 'Only the verified workspace owner can approve a listing gallery'; END IF;
  IF NOT EXISTS (SELECT 1 FROM listings l JOIN shops s ON s.id = pack.shop_id AND s.workspace_id = pack.workspace_id WHERE l.id = pack.listing_id AND l.workspace_id = pack.workspace_id AND NEW.manifest->'listing'->>'id' = l.id AND NEW.manifest->'listing'->>'title' = l.title AND NEW.manifest->'destination'->>'shopId' = s.id AND NEW.manifest->'destination'->>'shopName' = s.name AND NEW.manifest->'destination'->>'channel' = pack.channel AND NEW.manifest->>'heroId' = revision.hero_id::text AND NEW.manifest->'requirements' = revision.requirements) THEN RAISE EXCEPTION 'Approved manifest must retain its exact listing, local shop, channel and requirements'; END IF;
  IF jsonb_typeof(NEW.manifest->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.manifest->'items') IS DISTINCT FROM (SELECT count(*)::integer FROM media_pack_revision_items WHERE revision_id = revision.id) OR NOT EXISTS (SELECT 1 FROM media_pack_revision_items WHERE revision_id = revision.id AND kind = 'scene') THEN RAISE EXCEPTION 'Approved gallery needs an exact ordered image manifest and an approved scene'; END IF;
  IF EXISTS (SELECT 1 FROM media_pack_revision_items WHERE revision_id = revision.id AND length(trim(alt_text)) = 0) THEN RAISE EXCEPTION 'Every approved image needs alt text'; END IF;
  IF (revision.requirements->>'requireSizeGuide' = 'true' AND NOT EXISTS (SELECT 1 FROM media_pack_revision_items WHERE revision_id = revision.id AND kind = 'size-guide')) OR (revision.requirements->>'requireContentsGuide' = 'true' AND NOT EXISTS (SELECT 1 FROM media_pack_revision_items WHERE revision_id = revision.id AND kind = 'contents-guide')) OR (revision.requirements->>'requireFrameGuide' = 'true' AND NOT EXISTS (SELECT 1 FROM media_pack_revision_items WHERE revision_id = revision.id AND kind = 'frame-guide')) THEN RAISE EXCEPTION 'All applicable gallery guides must be present before approval'; END IF;
  SELECT COALESCE(r.id,revision.inherited_hero_review_id) INTO selected_review FROM (SELECT 1) anchor LEFT JOIN media_hero_reviews r ON r.revision_id = revision.id;
  IF NEW.hero_review_id IS DISTINCT FROM selected_review OR (revision.requirements->>'personalised' = 'true' AND selected_review IS NULL) THEN RAISE EXCEPTION 'Personalised gallery approval requires its current exact finished-example review'; END IF;
  IF selected_review IS NULL THEN
    IF NEW.manifest->'heroReview' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Manifest cannot invent a hero review'; END IF;
  ELSE
    IF NEW.manifest->'heroReview'->>'id' IS DISTINCT FROM selected_review::text THEN RAISE EXCEPTION 'Manifest must retain the exact hero review'; END IF;
  END IF;
  FOR gallery_item, ordinal IN SELECT value, ordinality FROM jsonb_array_elements(NEW.manifest->'items') WITH ORDINALITY LOOP
    SELECT * INTO stored_item FROM media_pack_revision_items WHERE revision_id = revision.id AND position = ordinal;
    IF stored_item.item_id IS NULL OR gallery_item->>'id' IS DISTINCT FROM stored_item.item_id::text OR gallery_item->>'kind' IS DISTINCT FROM stored_item.kind OR gallery_item->>'altText' IS DISTINCT FROM stored_item.alt_text OR gallery_item->>'position' IS DISTINCT FROM ordinal::text OR gallery_item->'source'->>'checksum' IS DISTINCT FROM stored_item.source_checksum OR (ordinal = 1 AND stored_item.item_id <> revision.hero_id) THEN RAISE EXCEPTION 'Manifest order, hero, descriptions and checksums must match the reviewed gallery'; END IF;
    IF stored_item.kind = 'scene' THEN
      IF gallery_item->'source'->>'kind' IS DISTINCT FROM 'scene' OR gallery_item->'source'->>'sceneRevisionId' IS DISTINCT FROM stored_item.scene_revision_id::text THEN RAISE EXCEPTION 'Manifest must retain each approved scene revision'; END IF;
    ELSE
      IF gallery_item->'source'->>'kind' IS DISTINCT FROM 'asset' OR gallery_item->'source'->>'assetId' IS DISTINCT FROM stored_item.asset_id::text THEN RAISE EXCEPTION 'Manifest must retain each exact uploaded image'; END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER media_pack_versions_guard BEFORE INSERT ON media_pack_versions FOR EACH ROW EXECUTE FUNCTION pp_media_version_guard();

COMMIT;
