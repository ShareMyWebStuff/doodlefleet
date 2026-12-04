BEGIN;
CREATE TABLE "digital_file_packs" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"listing_id" TEXT NOT NULL,"shop_id" TEXT NOT NULL,"channel" VARCHAR(40) NOT NULL,"current_revision" INTEGER NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "digital_file_packs_pkey" PRIMARY KEY("id"),
 CONSTRAINT "digital_file_packs_revision_check" CHECK("current_revision">0),
 CONSTRAINT "digital_file_packs_workspace_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_file_packs_listing_fkey" FOREIGN KEY("listing_id","workspace_id") REFERENCES "listings"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_file_packs_shop_fkey" FOREIGN KEY("shop_id","workspace_id") REFERENCES "shops"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "digital_file_packs_scope_key" ON "digital_file_packs"("id","workspace_id");
CREATE UNIQUE INDEX "digital_file_packs_destination_key" ON "digital_file_packs"("workspace_id","listing_id","shop_id","channel");
CREATE TABLE "digital_file_pack_revisions" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"pack_id" UUID NOT NULL,"number" INTEGER NOT NULL,"manifest" JSONB NOT NULL,"fingerprint" VARCHAR(64) NOT NULL,"request_key" UUID NOT NULL,"request_fingerprint" VARCHAR(64) NOT NULL,
 "actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,"released_at" TIMESTAMPTZ(6),"release_actor_id" TEXT,"release_actor_name" TEXT,"release_request_key" UUID,
 CONSTRAINT "digital_file_pack_revisions_pkey" PRIMARY KEY("id"),
 CONSTRAINT "digital_file_pack_revisions_number_check" CHECK("number">0),
 CONSTRAINT "digital_file_pack_revisions_release_check" CHECK(("released_at" IS NULL AND "release_actor_id" IS NULL AND "release_actor_name" IS NULL AND "release_request_key" IS NULL) OR ("released_at" IS NOT NULL AND "release_actor_id" IS NOT NULL AND "release_actor_name" IS NOT NULL AND "release_request_key" IS NOT NULL)),
 CONSTRAINT "digital_file_pack_revisions_pack_fkey" FOREIGN KEY("pack_id","workspace_id") REFERENCES "digital_file_packs"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "digital_file_pack_revisions_scope_key" ON "digital_file_pack_revisions"("id","workspace_id");
CREATE UNIQUE INDEX "digital_file_pack_revisions_number_key" ON "digital_file_pack_revisions"("pack_id","number");
CREATE UNIQUE INDEX "digital_file_pack_revisions_request_key" ON "digital_file_pack_revisions"("workspace_id","request_key");
CREATE UNIQUE INDEX "digital_file_pack_revisions_release_key" ON "digital_file_pack_revisions"("workspace_id","release_request_key");
CREATE INDEX "digital_file_pack_revisions_effective_idx" ON "digital_file_pack_revisions"("workspace_id","pack_id","released_at");
CREATE TABLE "digital_file_pack_items" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"revision_id" UUID NOT NULL,"print_approval_id" UUID NOT NULL,"render_id" UUID NOT NULL,
 CONSTRAINT "digital_file_pack_items_pkey" PRIMARY KEY("id"),
 CONSTRAINT "digital_file_pack_items_revision_fkey" FOREIGN KEY("revision_id","workspace_id") REFERENCES "digital_file_pack_revisions"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_file_pack_items_approval_fkey" FOREIGN KEY("print_approval_id","workspace_id") REFERENCES "print_approvals"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_file_pack_items_render_fkey" FOREIGN KEY("render_id","workspace_id") REFERENCES "artwork_renders"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX "digital_file_pack_items_revision_idx" ON "digital_file_pack_items"("workspace_id","revision_id");
CREATE TABLE "digital_order_file_bindings" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"order_id" TEXT NOT NULL,"shop_id" TEXT NOT NULL,"line_id" UUID NOT NULL,"listing_id" TEXT,"pack_id" UUID,"revision_id" UUID,"channel" VARCHAR(40) NOT NULL DEFAULT 'etsy',
 "purchase_at" TIMESTAMPTZ(6) NOT NULL,"resolution" VARCHAR(20) NOT NULL,"manifest" JSONB NOT NULL,"resolved_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "digital_order_file_bindings_pkey" PRIMARY KEY("id"),
 CONSTRAINT "digital_order_file_bindings_resolution_check" CHECK(("resolution"='resolved' AND "pack_id" IS NOT NULL AND "revision_id" IS NOT NULL) OR ("resolution" IN('no_pack','unmatched') AND "pack_id" IS NULL AND "revision_id" IS NULL)),
 CONSTRAINT "digital_order_file_bindings_order_fkey" FOREIGN KEY("order_id","workspace_id") REFERENCES "orders"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_order_file_bindings_line_fkey" FOREIGN KEY("line_id","workspace_id") REFERENCES "etsy_order_transactions"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_order_file_bindings_pack_fkey" FOREIGN KEY("pack_id","workspace_id") REFERENCES "digital_file_packs"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_order_file_bindings_revision_fkey" FOREIGN KEY("revision_id","workspace_id") REFERENCES "digital_file_pack_revisions"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "digital_order_file_bindings_scope_key" ON "digital_order_file_bindings"("id","workspace_id");
CREATE UNIQUE INDEX "digital_order_file_bindings_line_key" ON "digital_order_file_bindings"("line_id","workspace_id");
CREATE INDEX "digital_order_file_bindings_order_idx" ON "digital_order_file_bindings"("workspace_id","order_id");
CREATE TABLE "digital_file_deliveries" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"order_id" TEXT NOT NULL,"line_id" UUID NOT NULL,"binding_id" UUID NOT NULL,"revision_id" UUID NOT NULL,"source" VARCHAR(20) NOT NULL,"kind" VARCHAR(30) NOT NULL,"channel" VARCHAR(80) NOT NULL,"reference" VARCHAR(300) NOT NULL,"permission_reference" VARCHAR(1000) NOT NULL,
 "actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,"occurred_at" TIMESTAMPTZ(6) NOT NULL,"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,"request_key" UUID NOT NULL,"fingerprint" VARCHAR(64) NOT NULL,
 CONSTRAINT "digital_file_deliveries_pkey" PRIMARY KEY("id"),
 CONSTRAINT "digital_file_deliveries_kind_check" CHECK("source" IN('merchant','provider') AND "kind" IN('available','downloaded','manual_handoff')),
 CONSTRAINT "digital_file_deliveries_binding_fkey" FOREIGN KEY("binding_id","workspace_id") REFERENCES "digital_order_file_bindings"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "digital_file_deliveries_revision_fkey" FOREIGN KEY("revision_id","workspace_id") REFERENCES "digital_file_pack_revisions"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "digital_file_deliveries_request_key" ON "digital_file_deliveries"("workspace_id","request_key");
CREATE UNIQUE INDEX "digital_file_deliveries_external_key" ON "digital_file_deliveries"("workspace_id","line_id","channel","reference","kind");
CREATE INDEX "digital_file_deliveries_order_idx" ON "digital_file_deliveries"("workspace_id","order_id","occurred_at");
-- Saved file identities, released terms and purchase bindings are immutable.
CREATE FUNCTION pp049_immutable_pack_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Saved digital manifests are immutable'; END IF;
 IF OLD.id<>NEW.id OR OLD.workspace_id<>NEW.workspace_id OR OLD.pack_id<>NEW.pack_id OR OLD.number<>NEW.number OR OLD.manifest<>NEW.manifest OR OLD.fingerprint<>NEW.fingerprint OR OLD.request_key<>NEW.request_key OR OLD.request_fingerprint<>NEW.request_fingerprint OR OLD.actor_id<>NEW.actor_id OR OLD.actor_name<>NEW.actor_name OR OLD.created_at<>NEW.created_at OR OLD.released_at IS NOT NULL THEN RAISE EXCEPTION 'Saved digital manifests are immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER digital_pack_revision_immutable BEFORE UPDATE OR DELETE ON "digital_file_pack_revisions" FOR EACH ROW EXECUTE FUNCTION pp049_immutable_pack_revision();
CREATE FUNCTION pp049_immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Digital file evidence is immutable'; END $$;
CREATE TRIGGER digital_pack_item_immutable BEFORE UPDATE OR DELETE ON "digital_file_pack_items" FOR EACH ROW EXECUTE FUNCTION pp049_immutable_record();
CREATE TRIGGER digital_order_binding_immutable BEFORE UPDATE OR DELETE ON "digital_order_file_bindings" FOR EACH ROW EXECUTE FUNCTION pp049_immutable_record();
CREATE TRIGGER digital_delivery_immutable BEFORE UPDATE OR DELETE ON "digital_file_deliveries" FOR EACH ROW EXECUTE FUNCTION pp049_immutable_record();
COMMIT;
