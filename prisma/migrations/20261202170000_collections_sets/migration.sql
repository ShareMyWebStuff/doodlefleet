BEGIN;
-- Local verification purchases are explicit records, not imported channel orders.
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK(status IN ('pending','fulfilled','cancelled','local_test'));
-- CreateTable
CREATE TABLE "catalogue_skus" (
    "workspace_id" TEXT NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalogue_skus_pkey" PRIMARY KEY ("workspace_id","sku")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_products" (
    "collection_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "collection_products_pkey" PRIMARY KEY ("collection_id","product_id")
);

-- CreateTable
CREATE TABLE "collection_changes" (
    "id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "product_ids" JSONB NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_sets" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'draft',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMPTZ(6),

    CONSTRAINT "product_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_set_versions" (
    "id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "manifest" JSONB NOT NULL,
    "manifest_hash" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_set_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_set_components" (
    "id" UUID NOT NULL,
    "set_version_id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "artwork_version_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "product_set_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_lines" (
    "id" UUID NOT NULL,
    "order_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "external_line_ref" VARCHAR(200) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "set_id" UUID NOT NULL,
    "set_version_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "catalogue_skus_owner_key" ON "catalogue_skus"("kind", "owner_id");

-- CreateIndex
CREATE INDEX "collections_workspace_updated_idx" ON "collections"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "collections_scope_key" ON "collections"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_request_key" ON "collections"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "collection_products_position_key" ON "collection_products"("collection_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "collection_changes_revision_key" ON "collection_changes"("collection_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "collection_changes_request_key" ON "collection_changes"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "product_sets_workspace_updated_idx" ON "product_sets"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_sets_scope_key" ON "product_sets"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_sets_sku_key" ON "product_sets"("workspace_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "product_sets_request_key" ON "product_sets"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "product_set_versions_effective_idx" ON "product_set_versions"("set_id", "effective_at", "number");

-- CreateIndex
CREATE UNIQUE INDEX "product_set_versions_number_key" ON "product_set_versions"("set_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "product_set_versions_scope_key" ON "product_set_versions"("id", "set_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_set_versions_request_key" ON "product_set_versions"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "product_set_components_position_key" ON "product_set_components"("set_version_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "product_set_components_variant_key" ON "product_set_components"("set_version_id", "variant_id");

-- CreateIndex
CREATE INDEX "order_lines_set_purchase_idx" ON "order_lines"("workspace_id", "set_id", "purchase_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_lines_external_key" ON "order_lines"("order_id", "external_line_ref");

-- CreateIndex
CREATE UNIQUE INDEX "order_lines_request_key" ON "order_lines"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "orders_scope_key" ON "orders"("id", "workspace_id");

-- AddForeignKey
ALTER TABLE "catalogue_skus" ADD CONSTRAINT "catalogue_skus_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_collection_id_workspace_id_fkey" FOREIGN KEY ("collection_id", "workspace_id") REFERENCES "collections"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collection_changes" ADD CONSTRAINT "collection_changes_collection_id_workspace_id_fkey" FOREIGN KEY ("collection_id", "workspace_id") REFERENCES "collections"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_sets" ADD CONSTRAINT "product_sets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_set_versions" ADD CONSTRAINT "product_set_versions_set_id_workspace_id_fkey" FOREIGN KEY ("set_id", "workspace_id") REFERENCES "product_sets"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_set_components" ADD CONSTRAINT "product_set_components_set_version_id_set_id_workspace_id_fkey" FOREIGN KEY ("set_version_id", "set_id", "workspace_id") REFERENCES "product_set_versions"("id", "set_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_set_components" ADD CONSTRAINT "product_set_components_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_set_components" ADD CONSTRAINT "product_set_components_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_set_components" ADD CONSTRAINT "product_set_components_artwork_version_id_artwork_id_works_fkey" FOREIGN KEY ("artwork_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_set_version_id_set_id_workspace_id_fkey" FOREIGN KEY ("set_version_id", "set_id", "workspace_id") REFERENCES "product_set_versions"("id", "set_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Backfill the shared namespace without changing any existing single SKU.
INSERT INTO catalogue_skus(workspace_id,sku,kind,owner_id,created_at)
SELECT workspace_id,sku,'variant',id,created_at FROM product_variants;
ALTER TABLE catalogue_skus ADD CONSTRAINT catalogue_skus_values_check CHECK (kind IN ('variant','set') AND sku ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$');
ALTER TABLE collections ADD CONSTRAINT collections_values_check CHECK (length(btrim(name)) BETWEEN 1 AND 200 AND revision > 0 AND request_fingerprint ~ '^[0-9a-f]{64}$');
ALTER TABLE collection_products ADD CONSTRAINT collection_products_position_check CHECK (position BETWEEN 0 AND 199);
ALTER TABLE collection_changes ADD CONSTRAINT collection_changes_values_check CHECK (revision > 1 AND request_fingerprint ~ '^[0-9a-f]{64}$' AND COALESCE(jsonb_typeof(product_ids)='array',false));
ALTER TABLE product_sets ADD CONSTRAINT product_sets_values_check CHECK (length(btrim(name)) BETWEEN 1 AND 200 AND sku ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$' AND status IN ('draft','active','archived') AND current_version > 0 AND request_fingerprint ~ '^[0-9a-f]{64}$' AND ((status='archived')=(retired_at IS NOT NULL)));
ALTER TABLE product_set_versions ADD CONSTRAINT product_set_versions_values_check CHECK (number > 0 AND manifest_hash ~ '^[0-9a-f]{64}$' AND request_fingerprint ~ '^[0-9a-f]{64}$' AND COALESCE(jsonb_typeof(manifest)='object' AND manifest->>'name'=name AND manifest->>'sku'=sku AND jsonb_typeof(manifest->'components')='array' AND jsonb_array_length(manifest->'components') BETWEEN 1 AND 50,false));
ALTER TABLE product_set_components ADD CONSTRAINT product_set_components_values_check CHECK (position BETWEEN 0 AND 49 AND quantity BETWEEN 1 AND 999 AND COALESCE(jsonb_typeof(snapshot)='object' AND snapshot->>'variantId'=variant_id::text AND snapshot->>'productId'=product_id::text AND (snapshot->>'quantity')::int=quantity AND (snapshot->>'position')::int=position AND snapshot->'artwork'->>'id'=artwork_id AND snapshot->'artwork'->>'versionId'=artwork_version_id::text,false));
ALTER TABLE order_lines ADD CONSTRAINT order_lines_values_check CHECK (quantity BETWEEN 1 AND 999 AND market ~ '^[A-Z]{2}$' AND market <> 'UK' AND length(btrim(external_line_ref)) BETWEEN 1 AND 200 AND request_fingerprint ~ '^[0-9a-f]{64}$' AND snapshot_hash ~ '^[0-9a-f]{64}$' AND purchase_at <= created_at AND COALESCE(jsonb_typeof(snapshot)='object' AND snapshot->>'setId'=set_id::text AND (snapshot->>'quantity')::int=quantity AND snapshot->>'market'=market,false));

CREATE FUNCTION pp_catalogue_reservation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR pg_trigger_depth() < 2 THEN RAISE EXCEPTION 'Catalogue SKU reservations are retained and may only be created with a single or set'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER catalogue_skus_guard BEFORE INSERT OR UPDATE OR DELETE ON catalogue_skus FOR EACH ROW EXECUTE FUNCTION pp_catalogue_reservation_guard();
CREATE FUNCTION pp_catalogue_reserve_sku() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  INSERT INTO catalogue_skus(workspace_id,sku,kind,owner_id,created_at) VALUES(NEW.workspace_id,NEW.sku,CASE WHEN TG_TABLE_NAME='product_variants' THEN 'variant' ELSE 'set' END,NEW.id,NEW.created_at);
  RETURN NEW;
END $$;
CREATE TRIGGER product_variants_reserve_sku BEFORE INSERT ON product_variants FOR EACH ROW EXECUTE FUNCTION pp_catalogue_reserve_sku();
CREATE TRIGGER product_sets_reserve_sku BEFORE INSERT ON product_sets FOR EACH ROW EXECUTE FUNCTION pp_catalogue_reserve_sku();

CREATE FUNCTION pp_collection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Collections retain their history'; END IF;
  IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Collection identity is immutable'; END IF;
  IF TG_OP='UPDATE' AND NEW.revision <> OLD.revision+1 THEN RAISE EXCEPTION 'Collection changes must advance their revision once'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER collections_guard BEFORE UPDATE OR DELETE ON collections FOR EACH ROW EXECUTE FUNCTION pp_collection_guard();
CREATE FUNCTION pp_collection_history_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Saved collection and set evidence is immutable';
END $$;
CREATE TRIGGER collection_changes_immutable BEFORE UPDATE OR DELETE ON collection_changes FOR EACH ROW EXECUTE FUNCTION pp_collection_history_guard();
CREATE TRIGGER product_set_versions_immutable BEFORE UPDATE OR DELETE ON product_set_versions FOR EACH ROW EXECUTE FUNCTION pp_collection_history_guard();
CREATE TRIGGER product_set_components_immutable BEFORE UPDATE OR DELETE ON product_set_components FOR EACH ROW EXECUTE FUNCTION pp_collection_history_guard();
CREATE TRIGGER order_lines_immutable BEFORE UPDATE OR DELETE ON order_lines FOR EACH ROW EXECUTE FUNCTION pp_collection_history_guard();

CREATE FUNCTION pp_product_set_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'A sellable set and its SKU are retained'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.workspace_id,NEW.sku,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.sku,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Set identity and SKU are immutable'; END IF;
    IF OLD.status='archived' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A retired set is immutable'; END IF;
    IF NEW.current_version NOT IN (OLD.current_version,OLD.current_version+1) THEN RAISE EXCEPTION 'A set version must advance once'; END IF;
    IF NOT EXISTS(SELECT 1 FROM product_set_versions v WHERE v.set_id=NEW.id AND v.number=NEW.current_version AND v.name=NEW.name) THEN RAISE EXCEPTION 'Set name and current version must match retained evidence'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_sets_guard BEFORE UPDATE OR DELETE ON product_sets FOR EACH ROW EXECUTE FUNCTION pp_product_set_guard();
CREATE FUNCTION pp_set_version_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s product_sets%ROWTYPE; previous product_set_versions%ROWTYPE;
BEGIN
  SELECT * INTO s FROM product_sets WHERE id=NEW.set_id AND workspace_id=NEW.workspace_id FOR UPDATE;
  IF NOT FOUND OR s.status='archived' OR s.sku<>NEW.sku THEN RAISE EXCEPTION 'Choose a current set and its exact SKU'; END IF;
  SELECT * INTO previous FROM product_set_versions WHERE set_id=NEW.set_id ORDER BY number DESC LIMIT 1;
  IF NEW.number <> COALESCE(previous.number,0)+1 OR (previous.id IS NOT NULL AND NEW.effective_at<previous.effective_at) THEN RAISE EXCEPTION 'Set versions must advance without backdating'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_set_versions_insert BEFORE INSERT ON product_set_versions FOR EACH ROW EXECUTE FUNCTION pp_set_version_insert_guard();
CREATE FUNCTION pp_set_component_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v product_variants%ROWTYPE; p products%ROWTYPE; a artwork_versions%ROWTYPE; title text;
BEGIN
  SELECT * INTO v FROM product_variants WHERE id=NEW.variant_id AND product_id=NEW.product_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO p FROM products WHERE id=NEW.product_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO a FROM artwork_versions WHERE id=NEW.artwork_version_id AND artwork_id=NEW.artwork_id AND workspace_id=NEW.workspace_id;
  SELECT artworks.title INTO title FROM artworks WHERE id=NEW.artwork_id AND workspace_id=NEW.workspace_id;
  IF v.id IS NULL OR p.id IS NULL OR a.id IS NULL OR v.status='archived' OR p.source_artwork_id<>NEW.artwork_id OR NOT COALESCE(NEW.snapshot->>'sku'=v.sku AND NEW.snapshot->>'title'=p.name AND NEW.snapshot->>'productName'=p.name AND NEW.snapshot->>'type'=p.type AND NEW.snapshot->'size'=COALESCE(to_jsonb(v.size),'null'::jsonb) AND NEW.snapshot->'frame'=COALESCE(to_jsonb(v.frame),'null'::jsonb) AND NEW.snapshot->'finish'=COALESCE(to_jsonb(v.finish),'null'::jsonb) AND NEW.snapshot->'artwork'->>'sha256'=a.sha256 AND NEW.snapshot->'artwork'->>'title'=title AND (NEW.snapshot->'artwork'->>'number')::int=a.number AND (NEW.snapshot->'artwork'->>'width')::int=a.width AND (NEW.snapshot->'artwork'->>'height')::int=a.height AND NEW.snapshot->'artwork'->>'contentType'=a.content_type,false) THEN RAISE EXCEPTION 'Set components must snapshot the exact current variant specifications and selected immutable artwork'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_set_components_insert BEFORE INSERT ON product_set_components FOR EACH ROW EXECUTE FUNCTION pp_set_component_insert_guard();

-- These deferred constraints reject a set or version without all its rows,
-- while allowing the service to insert identity, version and components atomically.
CREATE FUNCTION pp_set_complete_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid; s product_sets%ROWTYPE; v product_set_versions%ROWTYPE; actual jsonb;
BEGIN
  IF TG_TABLE_NAME='product_sets' THEN sid:=NEW.id; ELSE sid:=NEW.set_id; END IF;
  SELECT * INTO s FROM product_sets WHERE id=sid;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v FROM product_set_versions WHERE set_id=sid AND number=s.current_version;
  IF v.id IS NULL OR s.name<>v.name THEN RAISE EXCEPTION 'A saved set must have its complete current version'; END IF;
  FOR v IN SELECT * FROM product_set_versions WHERE set_id=sid LOOP
    SELECT jsonb_agg(snapshot ORDER BY position) INTO actual FROM product_set_components WHERE set_version_id=v.id;
    IF actual IS DISTINCT FROM v.manifest->'components' THEN RAISE EXCEPTION 'Set components must exactly match the immutable version manifest'; END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER product_sets_complete AFTER INSERT OR UPDATE ON product_sets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_set_complete_guard();
CREATE CONSTRAINT TRIGGER product_set_versions_complete AFTER INSERT ON product_set_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_set_complete_guard();
CREATE CONSTRAINT TRIGGER product_set_components_complete AFTER INSERT ON product_set_components DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_set_complete_guard();

CREATE FUNCTION pp_order_line_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v product_set_versions%ROWTYPE; latest uuid; expected jsonb;
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=NEW.workspace_id AND u.id=NEW.actor_id AND u.role='seller' AND u."emailVerified" AND NOT COALESCE(u.banned,false)) THEN RAISE EXCEPTION 'Only the verified merchant owner may record an order line'; END IF;
  SELECT * INTO v FROM product_set_versions WHERE id=NEW.set_version_id AND set_id=NEW.set_id AND workspace_id=NEW.workspace_id;
  SELECT id INTO latest FROM product_set_versions WHERE set_id=NEW.set_id AND effective_at<=NEW.purchase_at ORDER BY effective_at DESC,number DESC LIMIT 1;
  IF v.id IS NULL OR latest IS DISTINCT FROM v.id OR EXISTS(SELECT 1 FROM product_sets WHERE id=NEW.set_id AND status='archived') THEN RAISE EXCEPTION 'The exact effective set version must be current and eligible for this purchase'; END IF;
  IF EXISTS(SELECT 1 FROM product_set_components c JOIN product_variants pv ON pv.id=c.variant_id WHERE c.set_version_id=v.id AND pv.status='archived') THEN RAISE EXCEPTION 'A retired component cannot be sold again'; END IF;
  IF EXISTS(
    SELECT 1 FROM product_set_components c JOIN products p ON p.id=c.product_id
    LEFT JOIN LATERAL (SELECT m.* FROM supplier_variant_mappings m WHERE m.variant_id=c.variant_id AND m.workspace_id=NEW.workspace_id AND m.market=NEW.market ORDER BY m.number DESC LIMIT 1) m ON true
    LEFT JOIN supplier_options o ON o.id=m.option_id
    LEFT JOIN print_approvals pa ON pa.id=m.print_approval_id
    LEFT JOIN print_revisions pr ON pr.id=pa.revision_id
    WHERE c.set_version_id=v.id AND p.type='physical' AND (m.id IS NULL OR o.withdrawn_at IS NOT NULL OR NOT NEW.market=ANY(o.markets) OR pr.input_version_id IS DISTINCT FROM c.artwork_version_id OR NOT EXISTS(SELECT 1 FROM supplier_inspections i JOIN supplier_samples ss ON ss.id=i.sample_id JOIN approval_requests ar ON ar.supplier_inspection_id=i.id WHERE i.option_id=o.id AND ss.market=NEW.market AND i.overall_pass AND ar.subject_kind='supplier_quality' AND ar.status='approved'))
  ) THEN RAISE EXCEPTION 'Every physical component needs its live exact-market qualified mapping and pinned approved artwork'; END IF;
  SELECT jsonb_agg(item || jsonb_build_object('totalQuantity',(item->>'quantity')::int*NEW.quantity) ORDER BY ordinal) INTO expected FROM jsonb_array_elements(v.manifest->'components') WITH ORDINALITY AS parts(item,ordinal);
  IF NOT COALESCE(NEW.snapshot->>'name'=v.name AND NEW.snapshot->>'sku'=v.sku AND (NEW.snapshot->>'version')::int=v.number AND NEW.snapshot->'components'=expected,false) THEN RAISE EXCEPTION 'An order line must retain the exact set version and multiplied component quantities'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_lines_insert BEFORE INSERT ON order_lines FOR EACH ROW EXECUTE FUNCTION pp_order_line_insert_guard();

COMMIT;

