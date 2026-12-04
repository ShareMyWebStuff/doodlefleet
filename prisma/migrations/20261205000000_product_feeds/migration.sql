-- CreateTable
CREATE TABLE "product_feed_configurations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "destination" VARCHAR(32) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "account_id" VARCHAR(100) NOT NULL,
    "data_source_id" VARCHAR(100) NOT NULL,
    "domain" VARCHAR(500) NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "language" VARCHAR(10) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "last_successful_at" TIMESTAMPTZ(6),
    "last_successful_delivery_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_feed_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_feed_eligibility_checks" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "configuration_id" UUID NOT NULL,
    "configuration_version" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_feed_eligibility_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_feed_item_bindings" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "configuration_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "variant_id" UUID NOT NULL,
    "approval_id" UUID NOT NULL,
    "approval_fingerprint" VARCHAR(64) NOT NULL,
    "hero_checksum" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "product_url" VARCHAR(2000) NOT NULL,
    "image_url" VARCHAR(2000) NOT NULL,
    "brand" VARCHAR(70) NOT NULL,
    "gtin" VARCHAR(50) NOT NULL,
    "mpn" VARCHAR(70) NOT NULL,
    "identifier_exists" BOOLEAN,
    "checks" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_feed_item_bindings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_feed_deliveries" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "configuration_id" UUID NOT NULL,
    "route" VARCHAR(16) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(80),
    "provider_account_id" VARCHAR(100),
    "reference" VARCHAR(100) NOT NULL,
    "identity_hash" VARCHAR(64) NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'queued',
    "initiator_id" TEXT NOT NULL,
    "initiator_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "lease_token" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outbound_started_at" TIMESTAMPTZ(6),
    "attempted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "external_reference" VARCHAR(500),
    "failure_code" VARCHAR(80),
    "next_action" VARCHAR(1000),
    "health_attempts" INTEGER NOT NULL DEFAULT 0,
    "health_status" VARCHAR(24),
    "health_requested_at" TIMESTAMPTZ(6),
    "health_checked_at" TIMESTAMPTZ(6),
    "health_failure_code" VARCHAR(80),
    "health_next_action" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_feed_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_feed_observations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "delivery_id" UUID NOT NULL,
    "feed_item_id" VARCHAR(50),
    "kind" VARCHAR(24) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "code" VARCHAR(80),
    "reference" VARCHAR(500) NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "origin" VARCHAR(20) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "product_feed_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_feed_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "delivery_id" UUID,
    "action" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_feed_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_feed_configurations_workspace_idx" ON "product_feed_configurations"("workspace_id", "shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_configurations_scope_key" ON "product_feed_configurations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_configurations_destination_key" ON "product_feed_configurations"("shop_id", "destination");

-- CreateIndex
CREATE INDEX "product_feed_checks_current_idx" ON "product_feed_eligibility_checks"("configuration_id", "configuration_version", "kind", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_bindings_source_key" ON "product_feed_item_bindings"("configuration_id", "listing_id", "variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_deliveries_reference_key" ON "product_feed_deliveries"("reference");

-- CreateIndex
CREATE INDEX "product_feed_deliveries_claim_idx" ON "product_feed_deliveries"("status", "next_attempt_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_deliveries_scope_key" ON "product_feed_deliveries"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_deliveries_identity_key" ON "product_feed_deliveries"("configuration_id", "identity_hash");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_deliveries_request_key" ON "product_feed_deliveries"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "product_feed_observations_delivery_idx" ON "product_feed_observations"("delivery_id", "checked_at");

-- CreateIndex
CREATE INDEX "product_feed_events_history_idx" ON "product_feed_events"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_feed_events_request_key" ON "product_feed_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "product_feed_configurations" ADD CONSTRAINT "product_feed_configurations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_configurations" ADD CONSTRAINT "product_feed_configurations_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_eligibility_checks" ADD CONSTRAINT "product_feed_eligibility_checks_configuration_id_workspace_fkey" FOREIGN KEY ("configuration_id", "workspace_id") REFERENCES "product_feed_configurations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_item_bindings" ADD CONSTRAINT "product_feed_item_bindings_configuration_id_workspace_id_fkey" FOREIGN KEY ("configuration_id", "workspace_id") REFERENCES "product_feed_configurations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_deliveries" ADD CONSTRAINT "product_feed_deliveries_configuration_id_workspace_id_fkey" FOREIGN KEY ("configuration_id", "workspace_id") REFERENCES "product_feed_configurations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_observations" ADD CONSTRAINT "product_feed_observations_delivery_id_workspace_id_fkey" FOREIGN KEY ("delivery_id", "workspace_id") REFERENCES "product_feed_deliveries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "product_feed_events" ADD CONSTRAINT "product_feed_events_delivery_id_workspace_id_fkey" FOREIGN KEY ("delivery_id", "workspace_id") REFERENCES "product_feed_deliveries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Retain exact approvals, observations and delivery intents without duplicating payloads in logs.
ALTER TABLE product_feed_configurations ADD CONSTRAINT product_feed_configuration_values CHECK(destination='google_merchant' AND version>0 AND length(account_id)>0 AND length(data_source_id)>0 AND market ~ '^[A-Z]{2}$');
ALTER TABLE product_feed_eligibility_checks ADD CONSTRAINT product_feed_check_values CHECK(kind IN('account','domain','checkout') AND status IN('not_checked','pass','fail') AND configuration_version>0);
ALTER TABLE product_feed_item_bindings ADD CONSTRAINT product_feed_binding_values CHECK(version>0 AND approval_fingerprint ~ '^[a-f0-9]{64}$' AND hero_checksum ~ '^[a-f0-9]{64}$');
ALTER TABLE product_feed_item_bindings ADD CONSTRAINT product_feed_binding_listing_fkey FOREIGN KEY(listing_id,workspace_id) REFERENCES listings(id,workspace_id) ON DELETE NO ACTION;
ALTER TABLE product_feed_item_bindings ADD CONSTRAINT product_feed_binding_variant_fkey FOREIGN KEY(variant_id) REFERENCES product_variants(id) ON DELETE NO ACTION;
ALTER TABLE product_feed_item_bindings ADD CONSTRAINT product_feed_binding_signoff_fkey FOREIGN KEY(approval_id) REFERENCES listing_publication_signoffs(id) ON DELETE NO ACTION;
ALTER TABLE product_feed_deliveries ADD CONSTRAINT product_feed_delivery_values CHECK(route IN('manual','integration') AND origin IN('manual','fixture','live') AND status IN('queued','running','awaiting_confirmation','delivered','failed','needs_reconciliation','paused') AND attempts>=0 AND health_attempts>=0 AND generation>0 AND ((lease_token IS NULL)=(lease_expires_at IS NULL)) AND (route<>'manual' OR(provider_key IS NULL AND origin='manual')) AND (route<>'integration' OR(provider_key IS NOT NULL AND origin IN('fixture','live'))) AND (status<>'delivered' OR(confirmed_at IS NOT NULL AND external_reference IS NOT NULL)) AND (health_status IS NULL OR health_status IN('queued','running','completed','failed','paused')));
ALTER TABLE product_feed_events ADD CONSTRAINT product_feed_event_outcome CHECK(outcome IN('requested','confirmed','failed','unknown','held'));
ALTER TABLE product_feed_observations ADD CONSTRAINT product_feed_observation_values CHECK(kind IN('item_approval','product_url','image_url') AND ((kind='item_approval' AND status IN('pending','approved','disapproved','removed')) OR(kind IN('product_url','image_url') AND status IN('pass','fail','not_checked','available','unavailable','unknown'))) AND origin IN('owner_reported','fixture','live'));
CREATE FUNCTION pp053_retained_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Product-feed evidence is retained and immutable'; END $$;
CREATE TRIGGER product_feed_checks_retained BEFORE UPDATE OR DELETE ON product_feed_eligibility_checks FOR EACH ROW EXECUTE FUNCTION pp053_retained_row();
CREATE TRIGGER product_feed_observations_retained BEFORE UPDATE OR DELETE ON product_feed_observations FOR EACH ROW EXECUTE FUNCTION pp053_retained_row();
CREATE TRIGGER product_feed_events_retained BEFORE UPDATE OR DELETE ON product_feed_events FOR EACH ROW EXECUTE FUNCTION pp053_retained_row();
CREATE FUNCTION pp053_binding_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a listing_publication_signoffs; v product_variants; c product_feed_configurations;
BEGIN
 SELECT * INTO a FROM listing_publication_signoffs WHERE id=NEW.approval_id;
 SELECT * INTO v FROM product_variants WHERE id=NEW.variant_id;
 SELECT * INTO c FROM product_feed_configurations WHERE id=NEW.configuration_id;
 IF a.id IS NULL OR v.id IS NULL OR c.id IS NULL OR a.workspace_id<>NEW.workspace_id OR v.workspace_id<>NEW.workspace_id OR c.workspace_id<>NEW.workspace_id OR a.listing_id<>NEW.listing_id OR a.shop_id<>c.shop_id OR a.fingerprint<>NEW.approval_fingerprint OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.snapshot->'variants') item WHERE item->>'id'=NEW.variant_id::text) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.snapshot->'media'->'items') item WHERE item->>'id'=a.snapshot->'media'->>'heroId' AND item->>'checksum'=NEW.hero_checksum) THEN RAISE EXCEPTION 'A public reference belongs to the exact approved shop listing, variant and hero'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER product_feed_binding_guard BEFORE INSERT OR UPDATE ON product_feed_item_bindings FOR EACH ROW EXECUTE FUNCTION pp053_binding_guard();
CREATE FUNCTION pp053_delivery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Delivery intents and confirmed outcomes are retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF(NEW.id,NEW.workspace_id,NEW.configuration_id,NEW.route,NEW.origin,NEW.provider_key,NEW.reference,NEW.identity_hash,NEW.snapshot_hash,NEW.snapshot,NEW.initiator_id,NEW.initiator_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.configuration_id,OLD.route,OLD.origin,OLD.provider_key,OLD.reference,OLD.identity_hash,OLD.snapshot_hash,OLD.snapshot,OLD.initiator_id,OLD.initiator_name,OLD.request_key,OLD.created_at) THEN RAISE EXCEPTION 'A feed intent keeps its exact source, destination and renderer snapshot'; END IF;
  IF OLD.outbound_started_at IS NOT NULL AND NEW.outbound_started_at IS DISTINCT FROM OLD.outbound_started_at THEN RAISE EXCEPTION 'A feed outbound fence cannot be removed or reset'; END IF;
  IF OLD.provider_account_id IS NOT NULL AND NEW.provider_account_id IS DISTINCT FROM OLD.provider_account_id THEN RAISE EXCEPTION 'A feed provider account cannot be retargeted'; END IF;
  IF OLD.status='delivered' AND(NEW.status,NEW.external_reference,NEW.confirmed_at) IS DISTINCT FROM(OLD.status,OLD.external_reference,OLD.confirmed_at) THEN RAISE EXCEPTION 'Confirmed delivery facts remain immutable; item health is separate'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER product_feed_delivery_guard BEFORE UPDATE OR DELETE ON product_feed_deliveries FOR EACH ROW EXECUTE FUNCTION pp053_delivery_guard();

CREATE FUNCTION pp053_success_pointer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.last_successful_delivery_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM product_feed_deliveries d WHERE d.id=NEW.last_successful_delivery_id AND d.configuration_id=NEW.id AND d.workspace_id=NEW.workspace_id AND d.status='delivered' AND d.confirmed_at=NEW.last_successful_at) THEN RAISE EXCEPTION 'Last successful delivery points to this source confirmed outcome'; END IF;
 IF TG_OP='UPDATE' AND(NEW.id,NEW.workspace_id,NEW.shop_id,NEW.destination) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.shop_id,OLD.destination) THEN RAISE EXCEPTION 'A product source cannot be moved to another shop or workspace'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER product_feed_success_pointer_guard BEFORE INSERT OR UPDATE ON product_feed_configurations FOR EACH ROW EXECUTE FUNCTION pp053_success_pointer_guard();
CREATE FUNCTION pp053_delivery_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c product_feed_configurations; item jsonb; a listing_publication_signoffs;
BEGIN
 SELECT * INTO c FROM product_feed_configurations WHERE id=NEW.configuration_id AND workspace_id=NEW.workspace_id;
 IF c.id IS NULL OR NEW.snapshot->>'schemaVersion'<>'1' OR NEW.snapshot->'configuration'->>'id' IS DISTINCT FROM c.id::text OR NEW.snapshot->'configuration'->>'shopId' IS DISTINCT FROM c.shop_id OR NEW.snapshot->'configuration'->>'accountId' IS DISTINCT FROM c.account_id OR NEW.snapshot->'configuration'->>'dataSourceId' IS DISTINCT FROM c.data_source_id OR NEW.snapshot->'configuration'->>'domain' IS DISTINCT FROM c.domain OR(NEW.snapshot->'configuration'->>'version')::int<>c.version OR NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.initiator_id,true) THEN RAISE EXCEPTION 'A feed intent requires its current owner and exact shop source'; END IF;
 IF(SELECT count(*) FROM jsonb_array_elements(NEW.snapshot->'items'))<>(SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(NEW.snapshot->'items')) THEN RAISE EXCEPTION 'Each stable variant ID occurs once in a feed'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.snapshot->'items') LOOP
  SELECT * INTO a FROM listing_publication_signoffs WHERE id=(item->'source'->>'signoffId')::uuid;
  IF a.id IS NULL OR a.workspace_id<>NEW.workspace_id OR a.shop_id<>c.shop_id OR a.listing_id IS DISTINCT FROM item->'source'->>'listingId' OR a.fingerprint IS DISTINCT FROM item->'source'->>'approvalFingerprint' OR item->>'id' IS DISTINCT FROM 'pv-'||substring(encode(sha256(convert_to(c.shop_id||':'||(item->'source'->>'variantId'),'UTF8')),'hex') from 1 for 40) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.snapshot->'variants') v WHERE v->>'id'=item->'source'->>'variantId') THEN RAISE EXCEPTION 'Each feed item retains its exact approved shop listing and variant'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER product_feed_delivery_insert_guard BEFORE INSERT ON product_feed_deliveries FOR EACH ROW EXECUTE FUNCTION pp053_delivery_insert_guard();

-- A source file replaces its entire remote source, so independent shops never share it.
CREATE UNIQUE INDEX product_feed_configurations_owning_source_key ON product_feed_configurations(destination,account_id,data_source_id);
