BEGIN;
-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_artwork_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "type" VARCHAR(16) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "size" VARCHAR(120),
    "frame" VARCHAR(120),
    "finish" VARCHAR(120),
    "combination_key" VARCHAR(400) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'draft',
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMPTZ(6),

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_listing_links" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "channel" VARCHAR(16) NOT NULL DEFAULT 'etsy',
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_listing_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "event" VARCHAR(32) NOT NULL,
    "details" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "products_workspace_updated_idx" ON "products"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "products_scope_key" ON "products"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_request_key" ON "products"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "product_variants_product_status_idx" ON "product_variants"("product_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_scope_key" ON "product_variants"("id", "product_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_sku_key" ON "product_variants"("workspace_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_combination_key" ON "product_variants"("product_id", "combination_key");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_request_key" ON "product_variants"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "product_listing_links_destination_idx" ON "product_listing_links"("workspace_id", "listing_id", "shop_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "product_listing_links_variant_destination_key" ON "product_listing_links"("variant_id", "listing_id", "shop_id", "channel");

-- CreateIndex
CREATE INDEX "product_events_product_created_idx" ON "product_events"("product_id", "created_at");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_source_artwork_id_workspace_id_fkey" FOREIGN KEY ("source_artwork_id", "workspace_id") REFERENCES "artworks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_listing_links" ADD CONSTRAINT "product_listing_links_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_listing_links" ADD CONSTRAINT "product_listing_links_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_listing_links" ADD CONSTRAINT "product_listing_links_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_listing_links" ADD CONSTRAINT "product_listing_links_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_events" ADD CONSTRAINT "product_events_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_events" ADD CONSTRAINT "product_events_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE products ADD CONSTRAINT products_values_check CHECK (type IN ('physical','digital') AND length(trim(name)) > 0 AND request_fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE product_variants ADD CONSTRAINT product_variants_values_check CHECK (
  sku ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$' AND sku = upper(trim(sku)) AND status IN ('draft','active','archived') AND
  request_fingerprint ~ '^[a-f0-9]{64}$' AND
  ((status = 'archived' AND retired_at IS NOT NULL) OR (status <> 'archived' AND retired_at IS NULL))
);
ALTER TABLE product_listing_links ADD CONSTRAINT product_listing_links_channel_check CHECK (channel = 'etsy');
ALTER TABLE product_events ADD CONSTRAINT product_events_values_check CHECK (event IN ('created','renamed','variant_added','status_changed','listing_linked') AND jsonb_typeof(details) = 'object');

CREATE FUNCTION pp_product_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Catalogue identities and source references are retained'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM artwork_versions v WHERE v.artwork_id = NEW.source_artwork_id AND v.workspace_id = NEW.workspace_id) THEN RAISE EXCEPTION 'A product requires source artwork with a completed master in its own workspace'; END IF;
  ELSE
    IF ROW(NEW.id,NEW.workspace_id,NEW.source_artwork_id,NEW.type,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.source_artwork_id,OLD.type,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Product source, type and creation identity are immutable'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_guard BEFORE INSERT OR UPDATE OR DELETE ON products FOR EACH ROW EXECUTE FUNCTION pp_product_guard();

-- Canonicalisation is performed by PostgreSQL as well as by the service, so
-- raw concurrent inserts cannot bypass the workspace SKU or tuple uniqueness.
CREATE FUNCTION pp_product_variant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  product_type text;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Variant SKUs and historical listing references are retained'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id,NEW.product_id,NEW.workspace_id,NEW.sku,NEW.size,NEW.frame,NEW.finish,NEW.combination_key,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.product_id,OLD.workspace_id,OLD.sku,OLD.size,OLD.frame,OLD.finish,OLD.combination_key,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Variant SKU, options, ownership and creation identity are immutable'; END IF;
    IF OLD.status = 'archived' AND ROW(NEW.status,NEW.retired_at) IS DISTINCT FROM ROW(OLD.status,OLD.retired_at) THEN RAISE EXCEPTION 'Retired variant history cannot be reactivated or rewritten'; END IF;
    RETURN NEW;
  END IF;
  SELECT type INTO product_type FROM products WHERE id = NEW.product_id AND workspace_id = NEW.workspace_id;
  IF product_type IS NULL THEN RAISE EXCEPTION 'Choose a product in the same workspace'; END IF;
  NEW.sku := upper(btrim(NEW.sku));
  NEW.size := NULLIF(btrim(regexp_replace(normalize(NEW.size,NFKC),'[[:space:]]+',' ','g')),'');
  NEW.frame := NULLIF(btrim(regexp_replace(normalize(NEW.frame,NFKC),'[[:space:]]+',' ','g')),'');
  NEW.finish := NULLIF(btrim(regexp_replace(normalize(NEW.finish,NFKC),'[[:space:]]+',' ','g')),'');
  IF coalesce(NEW.size,'') ~ '[[:cntrl:]]' OR coalesce(NEW.frame,'') ~ '[[:cntrl:]]' OR coalesce(NEW.finish,'') ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Variant options must contain readable values'; END IF;
  IF product_type = 'physical' THEN
    IF NEW.size IS NULL THEN RAISE EXCEPTION 'Physical variants require a print size'; END IF;
    IF NEW.frame IS NULL OR lower(NEW.frame) = 'unframed' THEN NEW.frame := 'Unframed'; END IF;
  ELSE
    IF NEW.frame IS NOT NULL OR NEW.finish IS NOT NULL THEN RAISE EXCEPTION 'Digital variants cannot have physical frame or finish values'; END IF;
  END IF;
  NEW.combination_key := lower(coalesce(NEW.size,'')) || chr(31) || lower(coalesce(NEW.frame,'')) || chr(31) || lower(coalesce(NEW.finish,''));
  RETURN NEW;
END $$;
CREATE TRIGGER product_variants_guard BEFORE INSERT OR UPDATE OR DELETE ON product_variants FOR EACH ROW EXECUTE FUNCTION pp_product_variant_guard();

CREATE FUNCTION pp_product_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Historical product listing associations are retained unchanged'; END IF;
  -- Match the application lock order and serialize even direct database links
  -- to one destination, while allowing several variants of the same product.
  PERFORM id FROM workspaces WHERE id = NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id AND v.workspace_id = NEW.workspace_id AND v.status <> 'archived') THEN RAISE EXCEPTION 'Choose a current variant belonging to this product and workspace'; END IF;
  IF NOT EXISTS (SELECT 1 FROM listings l WHERE l.id = NEW.listing_id AND l.workspace_id = NEW.workspace_id AND l.status <> 'archived') THEN RAISE EXCEPTION 'Choose a current listing in this workspace'; END IF;
  IF EXISTS (SELECT 1 FROM product_listing_links l WHERE l.workspace_id = NEW.workspace_id AND l.listing_id = NEW.listing_id AND l.shop_id = NEW.shop_id AND l.channel = NEW.channel AND l.product_id <> NEW.product_id) THEN RAISE EXCEPTION 'This listing destination is already associated with another product'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_listing_links_guard BEFORE INSERT OR UPDATE OR DELETE ON product_listing_links FOR EACH ROW EXECUTE FUNCTION pp_product_link_guard();

CREATE FUNCTION pp_product_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Catalogue action history is retained unchanged';
END $$;
CREATE TRIGGER product_events_guard BEFORE UPDATE OR DELETE ON product_events FOR EACH ROW EXECUTE FUNCTION pp_product_event_guard();

COMMIT;
