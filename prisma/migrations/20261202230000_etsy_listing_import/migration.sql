BEGIN;
-- CreateTable
CREATE TABLE "etsy_import_batches" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "shop_name" VARCHAR(200) NOT NULL,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "generation" INTEGER NOT NULL,
    "connection_id" TEXT NOT NULL,
    "source" VARCHAR(16) NOT NULL DEFAULT 'etsy',
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_import_items" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "batch_id" UUID NOT NULL,
    "external_listing_id" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "decision" JSONB,
    "decision_hash" VARCHAR(64),
    "request_key" UUID,
    "result_listing_id" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "applied_at" TIMESTAMPTZ(6),

    CONSTRAINT "etsy_import_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_external_listings" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "product_id" UUID,
    "external_shop_id" VARCHAR(80) NOT NULL,
    "external_shop_name" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(80) NOT NULL,
    "source_sequence" BIGINT NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_external_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_external_variations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "external_variation_id" VARCHAR(80) NOT NULL,
    "sku" VARCHAR(200),
    "properties" JSONB NOT NULL,
    "product_id" UUID,
    "variant_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_external_variations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "etsy_import_batches_workspace_created_idx" ON "etsy_import_batches"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_import_batches_scope_key" ON "etsy_import_batches"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_import_batches_request_key" ON "etsy_import_batches"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "etsy_import_items_batch_status_idx" ON "etsy_import_items"("batch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_import_items_listing_key" ON "etsy_import_items"("batch_id", "external_listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_import_items_request_key" ON "etsy_import_items"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "etsy_external_listings_workspace_listing_idx" ON "etsy_external_listings"("workspace_id", "listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_external_listings_scope_key" ON "etsy_external_listings"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_external_listings_identity_key" ON "etsy_external_listings"("workspace_id", "external_shop_id", "external_listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_external_listings_local_key" ON "etsy_external_listings"("workspace_id", "listing_id");

-- CreateIndex
CREATE INDEX "etsy_external_variations_variant_idx" ON "etsy_external_variations"("workspace_id", "variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_external_variations_identity_key" ON "etsy_external_variations"("link_id", "external_variation_id");

-- AddForeignKey
ALTER TABLE "etsy_import_batches" ADD CONSTRAINT "etsy_import_batches_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_import_batches" ADD CONSTRAINT "etsy_import_batches_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_import_items" ADD CONSTRAINT "etsy_import_items_batch_id_workspace_id_fkey" FOREIGN KEY ("batch_id", "workspace_id") REFERENCES "etsy_import_batches"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_listings" ADD CONSTRAINT "etsy_external_listings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_listings" ADD CONSTRAINT "etsy_external_listings_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_listings" ADD CONSTRAINT "etsy_external_listings_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_listings" ADD CONSTRAINT "etsy_external_listings_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_variations" ADD CONSTRAINT "etsy_external_variations_link_id_workspace_id_fkey" FOREIGN KEY ("link_id", "workspace_id") REFERENCES "etsy_external_listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_variations" ADD CONSTRAINT "etsy_external_variations_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_external_variations" ADD CONSTRAINT "etsy_external_variations_variant_id_product_id_workspace_i_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Every preview and permanent identity remains within a current owner's workspace.
CREATE FUNCTION pp_etsy_import_owner(workspace_value text, actor_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=w.owner_id WHERE w.id=workspace_value AND actor.id=actor_value AND actor.role='seller' AND actor."emailVerified" AND NOT COALESCE(actor.banned,false));
$$;
ALTER TABLE etsy_import_batches ADD CONSTRAINT etsy_import_batches_values_check CHECK(sequence>0 AND generation>=0 AND source IN ('etsy','local_review') AND external_shop_id ~ '^[1-9][0-9]{0,18}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND length(shop_name)>0 AND length(external_shop_name)>0 AND length(actor_name)>0);
ALTER TABLE etsy_import_items ADD CONSTRAINT etsy_import_items_values_check CHECK(external_listing_id ~ '^[1-9][0-9]{0,18}$' AND jsonb_typeof(payload)='object' AND snapshot_hash ~ '^[a-f0-9]{64}$' AND status IN ('pending','applied','skipped'));
ALTER TABLE etsy_external_listings ADD CONSTRAINT etsy_external_listings_values_check CHECK(source_sequence>0 AND external_shop_id ~ '^[1-9][0-9]{0,18}$' AND external_listing_id ~ '^[1-9][0-9]{0,18}$' AND jsonb_typeof(payload)='object' AND payload_hash ~ '^[a-f0-9]{64}$' AND length(actor_name)>0);
ALTER TABLE etsy_external_variations ADD CONSTRAINT etsy_external_variations_values_check CHECK(external_variation_id ~ '^[1-9][0-9]{0,18}$' AND jsonb_typeof(properties)='array' AND (variant_id IS NULL OR product_id IS NOT NULL) AND length(actor_name)>0);

CREATE FUNCTION pp_etsy_import_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Etsy import previews retain their original source and order'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only a current verified workspace owner may preview Etsy imports'; END IF;
  IF NOT EXISTS(SELECT 1 FROM etsy_shop_connections c WHERE c.shop_id=NEW.shop_id AND c.workspace_id=NEW.workspace_id AND c.status='connected' AND c.verified_shop_id=NEW.external_shop_id AND c.connection_id=NEW.connection_id AND c.generation=NEW.generation AND c.encrypted_tokens IS NOT NULL AND c.last_successful_check IS NOT NULL) THEN RAISE EXCEPTION 'Use this shop current verified Etsy identity'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_import_batches_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_import_batches FOR EACH ROW EXECUTE FUNCTION pp_etsy_import_batch_guard();

CREATE FUNCTION pp_etsy_import_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_actor text;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Reviewed Etsy import evidence is retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  SELECT actor_id INTO owner_actor FROM etsy_import_batches WHERE id=NEW.batch_id AND workspace_id=NEW.workspace_id;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,CASE WHEN TG_OP='INSERT' THEN owner_actor ELSE NEW.actor_id END) THEN RAISE EXCEPTION 'Only a current verified workspace owner may confirm Etsy imports'; END IF;
  IF NEW.payload->>'listingId' IS DISTINCT FROM NEW.external_listing_id OR jsonb_typeof(NEW.payload->'variations')<>'array' OR jsonb_array_length(NEW.payload->'variations')>10000 THEN RAISE EXCEPTION 'Retain the exact listing identity and bounded inventory source'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'pending' OR NEW.decision IS NOT NULL OR NEW.decision_hash IS NOT NULL OR NEW.request_key IS NOT NULL OR NEW.result_listing_id IS NOT NULL OR NEW.applied_at IS NOT NULL OR NEW.actor_id IS NOT NULL OR NEW.actor_name IS NOT NULL THEN RAISE EXCEPTION 'Fetched listings begin as unapplied preview rows'; END IF;
  ELSE
    IF OLD.status<>'pending' OR (NEW.id,NEW.workspace_id,NEW.batch_id,NEW.external_listing_id,NEW.payload,NEW.snapshot_hash) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.batch_id,OLD.external_listing_id,OLD.payload,OLD.snapshot_hash) THEN RAISE EXCEPTION 'A reviewed row has one immutable terminal receipt'; END IF;
    IF NEW.status NOT IN ('applied','skipped') OR NEW.request_key IS NULL OR NEW.decision_hash IS NULL OR NOT (NEW.decision_hash ~ '^[a-f0-9]{64}$') OR NEW.applied_at IS NULL OR NEW.actor_name IS NULL OR jsonb_typeof(NEW.decision)<>'object' THEN RAISE EXCEPTION 'Confirmation records its selection, actor and timestamp together'; END IF;
    IF NEW.status='skipped' AND (NEW.result_listing_id IS NOT NULL OR NEW.decision->>'action'<>'skip') THEN RAISE EXCEPTION 'Skipping an import cannot create a local record'; END IF;
    IF NEW.status='applied' AND (NEW.decision->>'action' NOT IN ('create','match') OR NOT EXISTS(SELECT 1 FROM listings l WHERE l.id=NEW.result_listing_id AND l.workspace_id=NEW.workspace_id)) THEN RAISE EXCEPTION 'An applied import names its actual local workspace listing'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_import_items_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_import_items FOR EACH ROW EXECUTE FUNCTION pp_etsy_import_item_guard();

CREATE FUNCTION pp_etsy_external_listing_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Confirmed Etsy listing identities and history are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the workspace owner may bind Etsy listings'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.shop_id,NEW.listing_id,NEW.external_shop_id,NEW.external_listing_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.listing_id,OLD.external_shop_id,OLD.external_listing_id,OLD.created_at) OR NEW.source_sequence<OLD.source_sequence OR OLD.product_id IS NOT NULL AND NEW.product_id IS DISTINCT FROM OLD.product_id) THEN RAISE EXCEPTION 'An external listing retains its original local identity and monotonic source order'; END IF;
  IF NOT EXISTS(SELECT 1 FROM etsy_import_batches b JOIN etsy_import_items i ON i.batch_id=b.id AND i.workspace_id=b.workspace_id WHERE b.workspace_id=NEW.workspace_id AND b.shop_id=NEW.shop_id AND b.external_shop_id=NEW.external_shop_id AND b.sequence=NEW.source_sequence AND i.external_listing_id=NEW.external_listing_id AND i.payload=NEW.payload AND i.snapshot_hash=NEW.payload_hash) THEN RAISE EXCEPTION 'A permanent identity requires its exact reviewed Etsy source'; END IF;
  IF NEW.payload->>'listingId' IS DISTINCT FROM NEW.external_listing_id THEN RAISE EXCEPTION 'The stored Etsy payload retains its listing identity'; END IF;
  IF NEW.product_id IS NOT NULL AND (EXISTS(SELECT 1 FROM listing_editor_states e WHERE e.listing_id=NEW.listing_id AND e.workspace_id=NEW.workspace_id AND e.product_id IS NOT NULL AND e.product_id<>NEW.product_id) OR EXISTS(SELECT 1 FROM product_listing_links l WHERE l.listing_id=NEW.listing_id AND l.workspace_id=NEW.workspace_id AND l.product_id<>NEW.product_id)) THEN RAISE EXCEPTION 'Importing retains the local listing original catalogue product'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_external_listings_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_external_listings FOR EACH ROW EXECUTE FUNCTION pp_etsy_external_listing_guard();

CREATE FUNCTION pp_etsy_external_variation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE retained boolean:=false;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Confirmed Etsy variation identities are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the workspace owner may bind Etsy variations'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.workspace_id,NEW.link_id,NEW.external_variation_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.link_id,OLD.external_variation_id,OLD.created_at) OR OLD.variant_id IS NOT NULL AND (NEW.variant_id,NEW.product_id) IS DISTINCT FROM (OLD.variant_id,OLD.product_id) THEN RAISE EXCEPTION 'Existing external variation mappings retain their exact historical SKU'; END IF;
    retained:=NEW.variant_id IS NOT DISTINCT FROM OLD.variant_id AND NEW.product_id IS NOT DISTINCT FROM OLD.product_id;
  END IF;
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM product_variants v JOIN etsy_external_listings l ON l.id=NEW.link_id AND l.workspace_id=v.workspace_id AND l.product_id=v.product_id WHERE v.id=NEW.variant_id AND v.product_id=NEW.product_id AND v.workspace_id=NEW.workspace_id AND (v.status<>'archived' OR retained)) THEN RAISE EXCEPTION 'Choose a current variant from this exact workspace product'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER etsy_external_variations_guard BEFORE INSERT OR UPDATE OR DELETE ON etsy_external_variations FOR EACH ROW EXECUTE FUNCTION pp_etsy_external_variation_guard();

-- All existing catalogue/editor writers must retain an imported identity's
-- chosen product, including sparse editors without historical variant links.
CREATE FUNCTION pp_etsy_imported_product_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NEW.product_id IS NOT NULL AND EXISTS(SELECT 1 FROM etsy_external_listings imported WHERE imported.workspace_id=NEW.workspace_id AND imported.listing_id=NEW.listing_id AND imported.product_id IS NOT NULL AND imported.product_id<>NEW.product_id) THEN
    RAISE EXCEPTION 'This listing editor retains another product through an imported Etsy identity';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_listing_links_etsy_identity_guard BEFORE INSERT ON product_listing_links FOR EACH ROW EXECUTE FUNCTION pp_etsy_imported_product_guard();
CREATE TRIGGER listing_editor_states_etsy_identity_guard BEFORE INSERT OR UPDATE ON listing_editor_states FOR EACH ROW EXECUTE FUNCTION pp_etsy_imported_product_guard();
COMMIT;
