BEGIN;
-- CreateTable
CREATE TABLE "listing_editor_states" (
    "listing_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "product_id" UUID,
    "shop_id" TEXT,
    "channel" VARCHAR(16),
    "market" VARCHAR(2) NOT NULL DEFAULT 'GB',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'GBP',
    "description" VARCHAR(10000) NOT NULL DEFAULT '',
    "tags" JSONB NOT NULL,
    "variants" JSONB NOT NULL,
    "media_pack_version_id" UUID,
    "create_request_key" UUID,
    "create_fingerprint" VARCHAR(64),
    "last_request_key" UUID,
    "last_fingerprint" VARCHAR(64),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listing_editor_states_pkey" PRIMARY KEY ("listing_id")
);

-- CreateIndex
CREATE INDEX "listing_editor_states_destination_idx" ON "listing_editor_states"("workspace_id", "shop_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "listing_editor_states_scope_key" ON "listing_editor_states"("listing_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "listing_editor_states_create_request_key" ON "listing_editor_states"("workspace_id", "create_request_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_pack_versions_editor_scope_key" ON "media_pack_versions"("id", "workspace_id");

-- AddForeignKey
ALTER TABLE "listing_editor_states" ADD CONSTRAINT "listing_editor_states_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_editor_states" ADD CONSTRAINT "listing_editor_states_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_editor_states" ADD CONSTRAINT "listing_editor_states_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_editor_states" ADD CONSTRAINT "listing_editor_states_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_editor_states" ADD CONSTRAINT "listing_editor_states_media_pack_version_id_workspace_id_fkey" FOREIGN KEY ("media_pack_version_id", "workspace_id") REFERENCES "media_pack_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Local draft constraints are separate from any marketplace publication rules.
CREATE FUNCTION pp_listing_editor_content_valid(tags_value jsonb, variants_value jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb; ids text[] := ARRAY[]::text[];
BEGIN
  IF NOT COALESCE(jsonb_typeof(tags_value)='array' AND jsonb_typeof(variants_value)='array',false) THEN RETURN false; END IF;
  IF jsonb_array_length(tags_value)>20 OR jsonb_array_length(variants_value)>200 THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(tags_value) LOOP
    IF jsonb_typeof(item)<>'string' OR length(btrim(item#>>'{}')) NOT BETWEEN 1 AND 100 THEN RETURN false; END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(variants_value) LOOP
    IF NOT COALESCE(jsonb_typeof(item)='object' AND item->>'variantId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' AND jsonb_typeof(item->'enabled')='boolean',false) THEN RETURN false; END IF;
    IF item->>'variantId'=ANY(ids) THEN RETURN false; END IF;
    ids:=array_append(ids,item->>'variantId');
    IF NOT (item ? 'pricingVersionId') OR NOT (item ? 'priceOverrideMinor') THEN RETURN false; END IF;
    IF item->'pricingVersionId'<>'null'::jsonb AND NOT COALESCE(item->>'pricingVersionId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',false) THEN RETURN false; END IF;
    IF item->'priceOverrideMinor'<>'null'::jsonb AND (jsonb_typeof(item->'priceOverrideMinor')<>'number' OR NOT (item->>'priceOverrideMinor' ~ '^[0-9]+$') OR (item->>'priceOverrideMinor')::numeric>1000000000) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;
ALTER TABLE listing_editor_states ADD CONSTRAINT listing_editor_states_values_check CHECK (
  version>0 AND (channel IS NULL OR channel IN ('etsy','shopify','woocommerce'))
  AND market ~ '^[A-Z]{2}$' AND currency IN ('GBP','EUR','USD','CAD','AUD')
  AND length(actor_id)>0 AND length(actor_name)>0
  AND ((create_request_key IS NULL)=(create_fingerprint IS NULL))
  AND ((last_request_key IS NULL)=(last_fingerprint IS NULL))
  AND (create_fingerprint IS NULL OR create_fingerprint ~ '^[0-9a-f]{64}$')
  AND (last_fingerprint IS NULL OR last_fingerprint ~ '^[0-9a-f]{64}$')
  AND pp_listing_editor_content_valid(tags,variants)
  AND (product_id IS NOT NULL OR jsonb_array_length(variants)=0)
);
CREATE FUNCTION pp_listing_editor_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM listings WHERE id=NEW.listing_id AND workspace_id=NEW.workspace_id AND status='draft') THEN RAISE EXCEPTION 'Edit a saved draft in its original workspace'; END IF;
  IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=NEW.actor_id LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE w.id=NEW.workspace_id AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND ((actor.id=w.owner_id AND actor.role='seller') OR (m.role='operator' AND actor.role IN ('seller','admin')))) THEN RAISE EXCEPTION 'Only a current owner or operator may change a draft'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.listing_id,NEW.workspace_id,NEW.create_request_key,NEW.create_fingerprint,NEW.created_at) IS DISTINCT FROM (OLD.listing_id,OLD.workspace_id,OLD.create_request_key,OLD.create_fingerprint,OLD.created_at) OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Draft editor identity is retained and content advances one version'; END IF;
  IF NOT pp_listing_editor_content_valid(NEW.tags,NEW.variants) THEN RAISE EXCEPTION 'Use valid local draft tags and exact variant selections'; END IF;
  IF EXISTS(SELECT 1 FROM product_listing_links WHERE workspace_id=NEW.workspace_id AND listing_id=NEW.listing_id AND product_id IS DISTINCT FROM NEW.product_id) THEN RAISE EXCEPTION 'Historical catalogue links retain their product; create another draft for another product'; END IF;
  IF NEW.media_pack_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM media_pack_versions v JOIN media_packs p ON p.id=v.pack_id AND p.workspace_id=v.workspace_id WHERE v.id=NEW.media_pack_version_id AND v.workspace_id=NEW.workspace_id AND p.listing_id=NEW.listing_id) THEN RAISE EXCEPTION 'Choose an approved gallery belonging to this exact workspace listing'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.variants) LOOP
    IF NOT EXISTS(SELECT 1 FROM product_variants v WHERE v.id::text=item->>'variantId' AND v.product_id=NEW.product_id AND v.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'A selected variant belongs to this workspace product'; END IF;
    IF item->'pricingVersionId'<>'null'::jsonb AND NOT EXISTS(SELECT 1 FROM pricing_versions v JOIN pricing_profiles p ON p.id=v.profile_id AND p.workspace_id=v.workspace_id WHERE v.id::text=item->>'pricingVersionId' AND v.workspace_id=NEW.workspace_id AND p.product_id=NEW.product_id AND p.variant_id::text=item->>'variantId') THEN RAISE EXCEPTION 'An approved source price belongs to the exact selected workspace variant'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_editor_states_guard BEFORE INSERT OR UPDATE ON listing_editor_states FOR EACH ROW EXECUTE FUNCTION pp_listing_editor_state_guard();

-- The existing PP020 insert path must not contradict a rich draft's chosen
-- product. Older databases retain their original function until this migration.
CREATE OR REPLACE FUNCTION pp_product_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Historical product listing associations are retained unchanged'; END IF;
  PERFORM id FROM workspaces WHERE id = NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id AND v.workspace_id = NEW.workspace_id AND v.status <> 'archived') THEN RAISE EXCEPTION 'Choose a current variant belonging to this product and workspace'; END IF;
  IF NOT EXISTS (SELECT 1 FROM listings l WHERE l.id = NEW.listing_id AND l.workspace_id = NEW.workspace_id AND l.status <> 'archived') THEN RAISE EXCEPTION 'Choose a current listing in this workspace'; END IF;
  IF EXISTS (SELECT 1 FROM product_listing_links l WHERE l.workspace_id = NEW.workspace_id AND l.listing_id = NEW.listing_id AND l.shop_id = NEW.shop_id AND l.channel = NEW.channel AND l.product_id <> NEW.product_id) THEN RAISE EXCEPTION 'This listing destination is already associated with another product'; END IF;
  IF EXISTS (SELECT 1 FROM listing_editor_states e WHERE e.workspace_id=NEW.workspace_id AND e.listing_id=NEW.listing_id AND e.product_id IS NOT NULL AND e.product_id<>NEW.product_id) THEN RAISE EXCEPTION 'This listing editor retains another product; create a separate draft'; END IF;
  RETURN NEW;
END $$;
COMMIT;
