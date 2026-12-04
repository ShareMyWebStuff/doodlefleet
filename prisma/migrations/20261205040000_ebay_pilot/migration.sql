-- CreateTable
CREATE TABLE "ebay_pilots" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_config_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_config_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_checks" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "config_revision_id" UUID NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "notes" VARCHAR(4000) NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_listing_previews" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "config_revision_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "source_signoff_id" UUID NOT NULL,
    "source_fingerprint" VARCHAR(64) NOT NULL,
    "source_snapshot" JSONB NOT NULL,
    "proposal" JSONB NOT NULL,
    "validation" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_listing_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_authorisations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "config_revision_id" UUID NOT NULL,
    "preview_id" UUID NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "scope" JSONB NOT NULL,
    "spend_limit_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_authorisations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_attempts" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "preview_id" UUID NOT NULL,
    "authorisation_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "provider_account_id" VARCHAR(200),
    "source_key" VARCHAR(200) NOT NULL,
    "identity_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "reference" VARCHAR(200) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "request_payload" JSONB,
    "payload_hash" VARCHAR(64),
    "initiator_id" TEXT NOT NULL,
    "initiator_name" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "lease_token" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6),
    "outbound_started_at" TIMESTAMPTZ(6),
    "attempted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "result" JSONB,
    "external_reference" VARCHAR(300),
    "failure_code" VARCHAR(80),
    "next_action" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_orders" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "shop_id" TEXT NOT NULL,
    "preview_id" UUID NOT NULL,
    "order_id" TEXT NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "seller_account_id" VARCHAR(200) NOT NULL,
    "external_order_id" VARCHAR(200) NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "payment_status" VARCHAR(16) NOT NULL,
    "cancellation_status" VARCHAR(16) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "currency" VARCHAR(3) NOT NULL,
    "original_snapshot" JSONB NOT NULL,
    "current_snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_lines" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_order_id" UUID NOT NULL,
    "external_line_id" VARCHAR(200) NOT NULL,
    "external_listing_id" VARCHAR(200) NOT NULL,
    "variant_id" UUID NOT NULL,
    "sku" VARCHAR(80) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_shipments" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_order_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "external_shipment_id" VARCHAR(200) NOT NULL,
    "carrier" VARCHAR(100) NOT NULL,
    "tracking_number" VARCHAR(200) NOT NULL,
    "dispatched_at" TIMESTAMPTZ(6) NOT NULL,
    "channel_confirmed_at" TIMESTAMPTZ(6) NOT NULL,
    "lines" JSONB NOT NULL,
    "source" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_financial_links" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "pilot_order_id" UUID,
    "attempt_id" UUID NOT NULL,
    "transaction_entry_id" UUID NOT NULL,
    "source" VARCHAR(80) NOT NULL,
    "reference" VARCHAR(300) NOT NULL,
    "external_line_id" VARCHAR(200),
    "origin" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_financial_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_scenarios" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "scenario" VARCHAR(16) NOT NULL,
    "number" INTEGER NOT NULL,
    "pilot_order_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_scenarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_rollout_signoffs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_rollout_signoffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "request_key" UUID,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "subject_id" VARCHAR(200) NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_discrepancies" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "key" VARCHAR(160) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "assignee_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "last_observed_at" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "ebay_pilot_discrepancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ebay_pilot_remote_observations" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "preview_id" UUID NOT NULL,
    "config_revision_id" UUID NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "account_id" VARCHAR(200) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "details" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ebay_pilot_remote_observations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilots_shop_id_key" ON "ebay_pilots"("shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilots_scope_key" ON "ebay_pilots"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilots_shop_scope_key" ON "ebay_pilots"("shop_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_config_revisions_number_key" ON "ebay_pilot_config_revisions"("pilot_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_config_revisions_scope_key" ON "ebay_pilot_config_revisions"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "ebay_pilot_checks_latest_idx" ON "ebay_pilot_checks"("pilot_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "ebay_pilot_listing_previews_source_idx" ON "ebay_pilot_listing_previews"("pilot_id", "listing_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_listing_previews_scope_key" ON "ebay_pilot_listing_previews"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_authorisations_scope_key" ON "ebay_pilot_authorisations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_attempts_reference_key" ON "ebay_pilot_attempts"("reference");

-- CreateIndex
CREATE INDEX "ebay_pilot_attempts_claim_idx" ON "ebay_pilot_attempts"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_attempts_identity_key" ON "ebay_pilot_attempts"("pilot_id", "kind", "identity_hash");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_attempts_scope_key" ON "ebay_pilot_attempts"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_orders_order_id_key" ON "ebay_pilot_orders"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_orders_external_key" ON "ebay_pilot_orders"("pilot_id", "external_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_orders_order_scope_key" ON "ebay_pilot_orders"("order_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_orders_scope_key" ON "ebay_pilot_orders"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_lines_external_key" ON "ebay_pilot_lines"("pilot_order_id", "external_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_lines_scope_key" ON "ebay_pilot_lines"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_shipments_external_key" ON "ebay_pilot_shipments"("pilot_order_id", "external_shipment_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_financial_links_transaction_entry_id_key" ON "ebay_pilot_financial_links"("transaction_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_financial_links_reference_key" ON "ebay_pilot_financial_links"("pilot_id", "source", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_scenarios_version_key" ON "ebay_pilot_scenarios"("pilot_id", "scenario", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_rollout_signoffs_fingerprint_key" ON "ebay_pilot_rollout_signoffs"("pilot_id", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_events_request_key" ON "ebay_pilot_events"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_discrepancies_task_id_key" ON "ebay_pilot_discrepancies"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "ebay_pilot_discrepancies_key" ON "ebay_pilot_discrepancies"("pilot_id", "key");

-- CreateIndex
CREATE INDEX "ebay_pilot_remote_observations_latest_idx" ON "ebay_pilot_remote_observations"("preview_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_workspace_scope_key" ON "product_variants"("id", "workspace_id");

-- AddForeignKey
ALTER TABLE "ebay_pilots" ADD CONSTRAINT "ebay_pilots_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilots" ADD CONSTRAINT "ebay_pilots_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_config_revisions" ADD CONSTRAINT "ebay_pilot_config_revisions_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_checks" ADD CONSTRAINT "ebay_pilot_checks_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_checks" ADD CONSTRAINT "ebay_pilot_checks_config_revision_id_workspace_id_fkey" FOREIGN KEY ("config_revision_id", "workspace_id") REFERENCES "ebay_pilot_config_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_listing_previews" ADD CONSTRAINT "ebay_pilot_listing_previews_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_listing_previews" ADD CONSTRAINT "ebay_pilot_listing_previews_config_revision_id_workspace_i_fkey" FOREIGN KEY ("config_revision_id", "workspace_id") REFERENCES "ebay_pilot_config_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_authorisations" ADD CONSTRAINT "ebay_pilot_authorisations_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_authorisations" ADD CONSTRAINT "ebay_pilot_authorisations_config_revision_id_workspace_id_fkey" FOREIGN KEY ("config_revision_id", "workspace_id") REFERENCES "ebay_pilot_config_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_authorisations" ADD CONSTRAINT "ebay_pilot_authorisations_preview_id_workspace_id_fkey" FOREIGN KEY ("preview_id", "workspace_id") REFERENCES "ebay_pilot_listing_previews"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_attempts" ADD CONSTRAINT "ebay_pilot_attempts_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_attempts" ADD CONSTRAINT "ebay_pilot_attempts_preview_id_workspace_id_fkey" FOREIGN KEY ("preview_id", "workspace_id") REFERENCES "ebay_pilot_listing_previews"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_attempts" ADD CONSTRAINT "ebay_pilot_attempts_authorisation_id_workspace_id_fkey" FOREIGN KEY ("authorisation_id", "workspace_id") REFERENCES "ebay_pilot_authorisations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_orders" ADD CONSTRAINT "ebay_pilot_orders_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_orders" ADD CONSTRAINT "ebay_pilot_orders_preview_id_workspace_id_fkey" FOREIGN KEY ("preview_id", "workspace_id") REFERENCES "ebay_pilot_listing_previews"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_orders" ADD CONSTRAINT "ebay_pilot_orders_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_lines" ADD CONSTRAINT "ebay_pilot_lines_pilot_order_id_workspace_id_fkey" FOREIGN KEY ("pilot_order_id", "workspace_id") REFERENCES "ebay_pilot_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_lines" ADD CONSTRAINT "ebay_pilot_lines_variant_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "workspace_id") REFERENCES "product_variants"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_shipments" ADD CONSTRAINT "ebay_pilot_shipments_pilot_order_id_workspace_id_fkey" FOREIGN KEY ("pilot_order_id", "workspace_id") REFERENCES "ebay_pilot_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_shipments" ADD CONSTRAINT "ebay_pilot_shipments_attempt_id_workspace_id_fkey" FOREIGN KEY ("attempt_id", "workspace_id") REFERENCES "ebay_pilot_attempts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_financial_links" ADD CONSTRAINT "ebay_pilot_financial_links_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_financial_links" ADD CONSTRAINT "ebay_pilot_financial_links_pilot_order_id_workspace_id_fkey" FOREIGN KEY ("pilot_order_id", "workspace_id") REFERENCES "ebay_pilot_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_financial_links" ADD CONSTRAINT "ebay_pilot_financial_links_attempt_id_workspace_id_fkey" FOREIGN KEY ("attempt_id", "workspace_id") REFERENCES "ebay_pilot_attempts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_financial_links" ADD CONSTRAINT "ebay_pilot_financial_links_transaction_entry_id_fkey" FOREIGN KEY ("transaction_entry_id") REFERENCES "transaction_entries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_scenarios" ADD CONSTRAINT "ebay_pilot_scenarios_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_scenarios" ADD CONSTRAINT "ebay_pilot_scenarios_pilot_order_id_workspace_id_fkey" FOREIGN KEY ("pilot_order_id", "workspace_id") REFERENCES "ebay_pilot_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_rollout_signoffs" ADD CONSTRAINT "ebay_pilot_rollout_signoffs_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_events" ADD CONSTRAINT "ebay_pilot_events_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_discrepancies" ADD CONSTRAINT "ebay_pilot_discrepancies_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_remote_observations" ADD CONSTRAINT "ebay_pilot_remote_observations_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "ebay_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ebay_pilot_remote_observations" ADD CONSTRAINT "ebay_pilot_remote_observations_preview_id_workspace_id_fkey" FOREIGN KEY ("preview_id", "workspace_id") REFERENCES "ebay_pilot_listing_previews"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- PP058: local shop configuration never mutates its existing Etsy connection.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_source_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (kind=''ebay_pilot'' AND checklist_source_id=''16.03''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_related_record_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR kind=''ebay_pilot'')';
END $$;
ALTER TABLE ebay_pilots ADD CONSTRAINT ebay_pilots_revision_value CHECK(current_revision>0);
ALTER TABLE ebay_pilot_config_revisions ADD CONSTRAINT ebay_pilot_config_revisions_values CHECK(number>0 AND fingerprint~'^[a-f0-9]{64}$' AND jsonb_typeof(content)='object' AND content->>'marketplaceId'='EBAY_GB' AND jsonb_typeof(content->'enabled')='boolean' AND jsonb_typeof(content->'listingIds')='array' AND jsonb_typeof(content->'variantIds')='array');
ALTER TABLE ebay_pilot_checks ADD CONSTRAINT ebay_pilot_checks_values CHECK(kind IN('seller_account','permissions','policies','fulfilment','range') AND status IN('passed','failed') AND checked_at<=created_at);
ALTER TABLE ebay_pilot_authorisations ADD CONSTRAINT ebay_pilot_authorisations_values CHECK(action IN('listing','paid_order','cancellation','dispatch') AND spend_limit_minor>=0 AND currency='GBP' AND expires_at>created_at AND fingerprint~'^[a-f0-9]{64}$');
ALTER TABLE ebay_pilot_attempts ADD CONSTRAINT ebay_pilot_attempts_values CHECK(kind IN('listing','paid_order','cancellation','dispatch') AND origin IN('fixture','sandbox','live') AND status IN('queued','running','confirmed','failed','needs_reconciliation','paused') AND identity_hash~'^[a-f0-9]{64}$' AND snapshot_hash~'^[a-f0-9]{64}$' AND (payload_hash IS NULL OR payload_hash~'^[a-f0-9]{64}$') AND attempts>=0 AND generation>=0 AND (status<>'confirmed' OR confirmed_at IS NOT NULL AND result IS NOT NULL));
ALTER TABLE ebay_pilot_orders ADD CONSTRAINT ebay_pilot_orders_values CHECK(origin IN('fixture','sandbox','live') AND payment_status IN('paid','unpaid') AND cancellation_status IN('none','cancelled') AND(cancellation_status<>'cancelled' OR cancelled_at IS NOT NULL));
ALTER TABLE ebay_pilot_lines ADD CONSTRAINT ebay_pilot_lines_values CHECK(quantity>0 AND unit_price_minor>=0);
ALTER TABLE ebay_pilot_scenarios ADD CONSTRAINT ebay_pilot_scenarios_values CHECK(scenario IN('shipped','cancelled') AND number>0);
ALTER TABLE ebay_pilot_remote_observations ADD CONSTRAINT ebay_pilot_remote_observations_values CHECK(status IN('absent','existing','unknown') AND origin IN('fixture','sandbox','live') AND fingerprint~'^[a-f0-9]{64}$' AND checked_at<=created_at);
ALTER TABLE ebay_pilot_discrepancies ADD CONSTRAINT ebay_pilot_discrepancies_values CHECK(status IN('open','resolved') AND(status<>'resolved' OR resolved_at IS NOT NULL));
CREATE FUNCTION pp058_actor() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('peppypress.ebay_actor',true),'') $$;
CREATE FUNCTION pp058_owner(wid text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=wid AND u.id=pp058_actor() AND u.role='seller' AND u."emailVerified"=true AND COALESCE(u.banned,false)=false) $$;
CREATE FUNCTION pp058_pilot_actor(pid uuid,wid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT pp058_owner(wid) OR EXISTS(SELECT 1 FROM ebay_pilots p JOIN ebay_pilot_config_revisions r ON r.pilot_id=p.id AND r.number=p.current_revision JOIN workspace_memberships m ON m.workspace_id=p.workspace_id AND m.user_id=r.content->>'responsibleId' AND m.role='operator' JOIN "user" u ON u.id=m.user_id AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN('seller','admin') WHERE p.id=pid AND p.workspace_id=wid AND u.id=pp058_actor())
$$;
CREATE FUNCTION pp058_retained() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'eBay pilot decisions, previews, origins and evidence are immutable retained facts'; END $$;
CREATE TRIGGER ebay_pilot_config_retained BEFORE UPDATE OR DELETE ON ebay_pilot_config_revisions FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_checks_retained BEFORE UPDATE OR DELETE ON ebay_pilot_checks FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_previews_retained BEFORE UPDATE OR DELETE ON ebay_pilot_listing_previews FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_authorisations_retained BEFORE UPDATE OR DELETE ON ebay_pilot_authorisations FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_remote_retained BEFORE UPDATE OR DELETE ON ebay_pilot_remote_observations FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_scenarios_retained BEFORE UPDATE OR DELETE ON ebay_pilot_scenarios FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_signoffs_retained BEFORE UPDATE OR DELETE ON ebay_pilot_rollout_signoffs FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_events_retained BEFORE UPDATE OR DELETE ON ebay_pilot_events FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE FUNCTION pp058_pilot_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' OR NOT pp058_owner(NEW.workspace_id) THEN RAISE EXCEPTION 'Only the actual merchant owner configures this exact eBay shop pilot'; END IF;
 IF TG_OP='INSERT' AND(NEW.creator_id IS DISTINCT FROM pp058_actor() OR NEW.current_revision<>1) THEN RAISE EXCEPTION 'Record the original owner and disabled-by-default pilot context'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.shop_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.shop_id,OLD.creator_id,OLD.creator_name,OLD.created_at) OR NEW.current_revision<>OLD.current_revision+1 OR NOT EXISTS(SELECT 1 FROM ebay_pilot_config_revisions r WHERE r.pilot_id=NEW.id AND r.number=NEW.current_revision)) THEN RAISE EXCEPTION 'A pilot change appends an exact configuration without moving shops'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_guard BEFORE INSERT OR UPDATE OR DELETE ON ebay_pilots FOR EACH ROW EXECUTE FUNCTION pp058_pilot_guard();
CREATE FUNCTION pp058_config_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT pp058_owner(NEW.workspace_id) OR NEW.actor_id IS DISTINCT FROM pp058_actor() OR NEW.number<>COALESCE((SELECT max(number)+1 FROM ebay_pilot_config_revisions WHERE pilot_id=NEW.pilot_id),1) THEN RAISE EXCEPTION 'Only the current owner appends one exact pilot configuration'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_config_guard BEFORE INSERT ON ebay_pilot_config_revisions FOR EACH ROW EXECUTE FUNCTION pp058_config_guard();
CREATE FUNCTION pp058_preview_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r ebay_pilot_config_revisions;
BEGIN
 SELECT * INTO r FROM ebay_pilot_config_revisions WHERE id=NEW.config_revision_id AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
 IF NOT pp058_pilot_actor(NEW.pilot_id,NEW.workspace_id) OR NEW.actor_id IS DISTINCT FROM pp058_actor() OR r.id IS NULL OR NOT(r.content->'listingIds' ? NEW.listing_id) OR NOT EXISTS(SELECT 1 FROM listing_publication_signoffs s JOIN approval_requests a ON a.id=s.approval_request_id WHERE s.id=NEW.source_signoff_id AND s.listing_id=NEW.listing_id AND s.workspace_id=NEW.workspace_id AND a.status='approved') THEN RAISE EXCEPTION 'A preview pins an exact approved source inside the owner-selected merchant range'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.proposal->'variants') v WHERE NOT(r.content->'variantIds' ? (v->>'variantId'))) THEN RAISE EXCEPTION 'A proposal cannot expand the approved SKU range'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_preview_guard BEFORE INSERT ON ebay_pilot_listing_previews FOR EACH ROW EXECUTE FUNCTION pp058_preview_guard();
CREATE FUNCTION pp058_authorisation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ebay_pilot_listing_previews; r ebay_pilot_config_revisions;
BEGIN
 SELECT * INTO p FROM ebay_pilot_listing_previews WHERE id=NEW.preview_id AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO r FROM ebay_pilot_config_revisions WHERE id=NEW.config_revision_id AND pilot_id=NEW.pilot_id;
 IF NOT pp058_owner(NEW.workspace_id) OR NEW.actor_id IS DISTINCT FROM pp058_actor() OR p.id IS NULL OR r.id IS NULL OR p.config_revision_id<>r.id OR NEW.snapshot->>'previewId'<>p.id::text OR NEW.snapshot->>'previewFingerprint'<>p.fingerprint OR NEW.snapshot->>'action'<>NEW.action OR NEW.snapshot->'scope' IS DISTINCT FROM NEW.scope OR (NEW.snapshot->>'spendLimitMinor')::integer<>NEW.spend_limit_minor OR NEW.snapshot->>'currency'<>NEW.currency THEN RAISE EXCEPTION 'Separate owner authority is required for the exact operation, preview, scope and spend'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_authorisation_guard BEFORE INSERT ON ebay_pilot_authorisations FOR EACH ROW EXECUTE FUNCTION pp058_authorisation_guard();
CREATE FUNCTION pp058_attempt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a ebay_pilot_authorisations;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain eBay outcomes and uncertain references'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT * INTO a FROM ebay_pilot_authorisations WHERE id=NEW.authorisation_id AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
  IF NOT pp058_pilot_actor(NEW.pilot_id,NEW.workspace_id) OR NEW.initiator_id IS DISTINCT FROM pp058_actor() OR a.id IS NULL OR a.action<>NEW.kind OR a.preview_id<>NEW.preview_id OR NEW.snapshot->>'authorisationId'<>a.id::text OR NEW.snapshot-'authorisationId' IS DISTINCT FROM a.snapshot OR NEW.snapshot->>'metadataOrigin'<>NEW.origin THEN RAISE EXCEPTION 'Persist only the exact separately authorised pilot intent with server-fixed provenance'; END IF;
 ELSE
  IF (NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.preview_id,NEW.authorisation_id,NEW.kind,NEW.origin,NEW.provider_key,NEW.source_key,NEW.identity_hash,NEW.reference,NEW.snapshot,NEW.snapshot_hash,NEW.initiator_id,NEW.initiator_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.preview_id,OLD.authorisation_id,OLD.kind,OLD.origin,OLD.provider_key,OLD.source_key,OLD.identity_hash,OLD.reference,OLD.snapshot,OLD.snapshot_hash,OLD.initiator_id,OLD.initiator_name,OLD.created_at) THEN RAISE EXCEPTION 'A retry cannot change the exact account, proposal, payload identity or provenance'; END IF;
  IF OLD.provider_account_id IS NOT NULL AND NEW.provider_account_id IS DISTINCT FROM OLD.provider_account_id OR OLD.request_payload IS NOT NULL AND(NEW.request_payload IS DISTINCT FROM OLD.request_payload OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash) OR OLD.outbound_started_at IS NOT NULL AND NEW.outbound_started_at IS DISTINCT FROM OLD.outbound_started_at THEN RAISE EXCEPTION 'Retain the bound account, first outbound payload and uncertainty fence'; END IF;
  IF OLD.status='confirmed' AND(NEW.status<>'confirmed' OR NEW.result IS DISTINCT FROM OLD.result OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at OR NEW.external_reference IS DISTINCT FROM OLD.external_reference) THEN RAISE EXCEPTION 'A confirmed outcome cannot be reversed or replaced'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_attempt_guard BEFORE INSERT OR UPDATE OR DELETE ON ebay_pilot_attempts FOR EACH ROW EXECUTE FUNCTION pp058_attempt_guard();
CREATE FUNCTION pp058_rollout_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT pp058_owner(NEW.workspace_id) OR NEW.actor_id IS DISTINCT FROM pp058_actor() OR NEW.snapshot->>'liveReady'<>'true' OR NEW.snapshot->>'fingerprint'<>NEW.fingerprint THEN RAISE EXCEPTION 'Broader rollout requires the owner and exact reconciled live pilot evidence'; END IF;
 IF (SELECT count(DISTINCT s.scenario) FROM ebay_pilot_scenarios s JOIN ebay_pilot_orders o ON o.id=s.pilot_order_id AND o.pilot_id=s.pilot_id AND o.workspace_id=s.workspace_id WHERE s.pilot_id=NEW.pilot_id AND s.workspace_id=NEW.workspace_id AND o.origin='live' AND s.number=(SELECT max(current.number) FROM ebay_pilot_scenarios current WHERE current.pilot_id=s.pilot_id AND current.scenario=s.scenario))<>2 THEN RAISE EXCEPTION 'Fixture or sandbox labels cannot establish live readiness for either shop journey'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_rollout_guard BEFORE INSERT ON ebay_pilot_rollout_signoffs FOR EACH ROW EXECUTE FUNCTION pp058_rollout_guard();


-- A responsible pilot operator may project only facts already confirmed by
-- the exact durable pilot receipt. This grants no general finance authority.
CREATE FUNCTION pp058_ebay_source_fact(entry_record transaction_entries) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(entry_record.source='ebay_pilot' AND entry_record.status='confirmed' AND entry_record.bound_line_id IS NULL AND entry_record.replacement_revision_id IS NULL AND EXISTS(
  SELECT 1 FROM ebay_pilot_attempts a JOIN ebay_pilots p ON p.id=a.pilot_id AND p.workspace_id=a.workspace_id
  JOIN workspaces w ON w.id=p.workspace_id
  JOIN ebay_pilot_authorisations authority ON authority.id=a.authorisation_id AND authority.pilot_id=p.id AND authority.workspace_id=p.workspace_id
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(a.result->'financial','[]'::jsonb)) AS fact(value)
  WHERE a.id::text=entry_record.source_snapshot->>'attemptId' AND p.id::text=entry_record.source_snapshot->>'pilotId'
   AND p.workspace_id=entry_record.workspace_id AND p.shop_id=entry_record.shop_id AND a.status='confirmed' AND a.confirmed_at IS NOT NULL
   AND authority.actor_id=w.owner_id AND a.result->>'reference'=a.reference AND a.result->>'kind'=a.kind
   AND a.result->>'accountId'=a.snapshot->'config'->>'sellerAccountId' AND a.origin=entry_record.source_snapshot->>'origin'
   AND (pp_transaction_authorised(p.workspace_id,p.shop_id) OR (a.id::text=current_setting('peppypress.ebay_attempt',true)
     AND current_setting('peppypress.transaction_actor',true)=pp058_actor() AND pp058_pilot_actor(p.id,p.workspace_id)))
   AND entry_record.reference='ep:'||p.id::text||':'||a.origin||':'||(fact.value->>'source')||':'||(fact.value->>'reference')
   AND entry_record.source_snapshot->>'providerSource'=fact.value->>'source' AND entry_record.source_snapshot->>'providerReference'=fact.value->>'reference'
   AND (entry_record.source_snapshot->>'externalOrderId') IS NOT DISTINCT FROM(fact.value->>'externalOrderId')
   AND (entry_record.source_snapshot->>'externalLineId') IS NOT DISTINCT FROM(fact.value->>'externalLineId')
   AND entry_record.category=fact.value->>'category' AND entry_record.amount_minor=(fact.value->>'amountMinor')::integer
   AND entry_record.currency=fact.value->>'currency' AND entry_record.currency='GBP' AND entry_record.divisor=100
   AND entry_record.occurred_at=(fact.value->>'occurredAt')::timestamptz
   AND entry_record.component_key='ebay:'||COALESCE(fact.value->>'externalLineId','order')||':'||entry_record.category
   AND ((fact.value->>'externalOrderId' IS NULL AND entry_record.bound_order_id IS NULL AND NOT entry_record.source_bound)
    OR EXISTS(SELECT 1 FROM ebay_pilot_orders o WHERE o.pilot_id=p.id AND o.workspace_id=p.workspace_id AND o.shop_id=p.shop_id
      AND o.external_order_id=fact.value->>'externalOrderId' AND o.order_id=entry_record.bound_order_id AND o.origin=a.origin
      AND o.seller_account_id=a.result->>'accountId' AND entry_record.source_bound=(entry_record.category<>'supplier_charge')
      AND (fact.value->>'externalLineId' IS NULL OR EXISTS(SELECT 1 FROM ebay_pilot_lines l WHERE l.pilot_order_id=o.id
        AND l.workspace_id=o.workspace_id AND l.external_line_id=fact.value->>'externalLineId'))))
 ),false)
$$;

CREATE FUNCTION pp058_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ebay_pilots; a ebay_pilot_attempts;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain eBay purchase and cancellation history'; END IF;
 SELECT * INTO p FROM ebay_pilots WHERE id=NEW.pilot_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id;
 IF p.id IS NULL OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.workspace_id=NEW.workspace_id AND o.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'eBay receipts link only their exact generic shop order'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.shop_id,NEW.preview_id,NEW.order_id,NEW.origin,NEW.provider_key,NEW.seller_account_id,NEW.external_order_id,NEW.purchase_at,NEW.currency,NEW.original_snapshot,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.shop_id,OLD.preview_id,OLD.order_id,OLD.origin,OLD.provider_key,OLD.seller_account_id,OLD.external_order_id,OLD.purchase_at,OLD.currency,OLD.original_snapshot,OLD.created_at)
    OR NEW.source_updated_at<OLD.source_updated_at OR OLD.cancellation_status='cancelled' AND(NEW.cancellation_status<>'cancelled' OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at) OR OLD.payment_status='paid' AND NEW.payment_status<>'paid' THEN RAISE EXCEPTION 'A delayed observation cannot rewrite purchase identity or reopen cancellation'; END IF;
 END IF;
 SELECT * INTO a FROM ebay_pilot_attempts WHERE id::text=current_setting('peppypress.ebay_attempt',true) AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id AND status='confirmed';
 IF a.id IS NULL OR a.origin<>NEW.origin OR a.provider_key<>NEW.provider_key OR a.result->>'accountId'<>NEW.seller_account_id
   OR NOT (a.kind='paid_order' AND a.preview_id=NEW.preview_id AND a.result->'order'->>'externalOrderId'=NEW.external_order_id
    OR a.kind='cancellation' AND a.result->'cancellation'->>'externalOrderId'=NEW.external_order_id AND a.snapshot->'scope'->>'orderId'=NEW.id::text)
  THEN RAISE EXCEPTION 'A server-stamped confirmed eBay receipt is required for its exact order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_order_guard BEFORE INSERT OR UPDATE OR DELETE ON ebay_pilot_orders FOR EACH ROW EXECUTE FUNCTION pp058_order_guard();
CREATE TRIGGER ebay_pilot_lines_retained BEFORE UPDATE OR DELETE ON ebay_pilot_lines FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_shipments_retained BEFORE UPDATE OR DELETE ON ebay_pilot_shipments FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE TRIGGER ebay_pilot_financial_links_retained BEFORE UPDATE OR DELETE ON ebay_pilot_financial_links FOR EACH ROW EXECUTE FUNCTION pp058_retained();
CREATE FUNCTION pp058_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM ebay_pilot_orders o JOIN ebay_pilot_attempts a ON a.id::text=current_setting('peppypress.ebay_attempt',true) AND a.pilot_id=o.pilot_id AND a.workspace_id=o.workspace_id
   CROSS JOIN LATERAL jsonb_array_elements(a.result->'order'->'lines') AS purchased(value)
   WHERE o.id=NEW.pilot_order_id AND o.workspace_id=NEW.workspace_id AND a.status='confirmed' AND a.kind='paid_order'
    AND a.result->'order'->>'externalOrderId'=o.external_order_id AND NEW.external_line_id=purchased.value->>'externalLineId'
    AND NEW.external_listing_id=purchased.value->>'externalListingId' AND NEW.sku=purchased.value->>'sku'
    AND NEW.quantity=(purchased.value->>'quantity')::integer AND NEW.unit_price_minor=(purchased.value->>'unitPriceMinor')::integer
    AND NEW.currency=purchased.value->>'currency' AND NEW.variant_id::text=a.snapshot->'scope'->>'variantId'
    AND EXISTS(SELECT 1 FROM product_variants v WHERE v.id=NEW.variant_id AND v.workspace_id=NEW.workspace_id AND v.sku=NEW.sku)) THEN RAISE EXCEPTION 'An eBay line retains its exact purchased identity, SKU, quantity and price'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_line_guard BEFORE INSERT ON ebay_pilot_lines FOR EACH ROW EXECUTE FUNCTION pp058_line_guard();
CREATE FUNCTION pp058_shipment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a ebay_pilot_attempts; o ebay_pilot_orders;
BEGIN
 SELECT * INTO a FROM ebay_pilot_attempts WHERE id=NEW.attempt_id AND workspace_id=NEW.workspace_id AND status='confirmed' AND kind='dispatch';
 SELECT * INTO o FROM ebay_pilot_orders WHERE id=NEW.pilot_order_id AND workspace_id=NEW.workspace_id;
 IF a.id IS NULL OR o.id IS NULL OR a.pilot_id<>o.pilot_id OR a.origin<>NEW.origin OR o.origin<>NEW.origin OR a.snapshot->'scope'->>'orderId'<>o.id::text
  OR a.result->'shipment'->>'externalOrderId'<>o.external_order_id OR a.result->'shipment'->>'externalShipmentId'<>NEW.external_shipment_id
  OR a.result->'shipment'->>'carrier'<>NEW.carrier OR a.result->'shipment'->>'trackingNumber'<>NEW.tracking_number
  OR (a.result->'shipment'->>'dispatchedAt')::timestamptz IS DISTINCT FROM NEW.dispatched_at
  OR (a.result->'shipment'->>'channelConfirmedAt')::timestamptz IS DISTINCT FROM NEW.channel_confirmed_at
  THEN RAISE EXCEPTION 'A supplier label or production state is not confirmed eBay dispatch evidence'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_shipment_guard BEFORE INSERT ON ebay_pilot_shipments FOR EACH ROW EXECUTE FUNCTION pp058_shipment_guard();
CREATE FUNCTION pp058_financial_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e transaction_entries; a ebay_pilot_attempts;
BEGIN
 SELECT * INTO e FROM transaction_entries WHERE id=NEW.transaction_entry_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO a FROM ebay_pilot_attempts WHERE id=NEW.attempt_id AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id AND status='confirmed';
 IF a.id IS NULL OR e.id IS NULL OR a.origin<>NEW.origin OR NOT pp058_ebay_source_fact(e) OR e.source_snapshot->>'attemptId'<>a.id::text
  OR NEW.source<>a.origin||':'||(e.source_snapshot->>'providerSource') OR NEW.reference<>e.source_snapshot->>'providerReference'
  OR NEW.external_line_id IS DISTINCT FROM(e.source_snapshot->>'externalLineId')
  OR (NEW.pilot_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ebay_pilot_orders o WHERE o.id=NEW.pilot_order_id AND o.pilot_id=NEW.pilot_id AND o.workspace_id=NEW.workspace_id AND o.order_id=e.bound_order_id)) THEN RAISE EXCEPTION 'Financial provenance links the one exact confirmed provider observation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ebay_pilot_financial_link_guard BEFORE INSERT ON ebay_pilot_financial_links FOR EACH ROW EXECUTE FUNCTION pp058_financial_link_guard();

-- Preserve PP038/039 guards; the only added source is a proved pilot receipt.
CREATE OR REPLACE FUNCTION pp_transaction_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt etsy_order_receipts;transaction_line etsy_order_transactions;refund_execution order_refund_executions;replacement_revision customer_replacement_revisions;selected_case customer_cases;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Original financial observations are immutable';END IF;
 IF NEW.source='ebay_pilot' AND NOT pp058_ebay_source_fact(NEW) THEN RAISE EXCEPTION 'Only the exact retained confirmed eBay observation has financial effect'; END IF;
 IF TG_OP='UPDATE' AND NEW.source='ebay_pilot' AND NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id) AND NOT(OLD.source_bound AND OLD.bound_order_id IS NOT NULL AND OLD.current_allocation=0 AND NEW.current_allocation=1 AND pp058_ebay_source_fact(NEW)) THEN RAISE EXCEPTION 'Pilot assignment may only complete the first exact canonical allocation; unbound charges require financial authority'; END IF;
 IF NOT (pp_transaction_authorised(NEW.workspace_id,NEW.shop_id) OR pp058_ebay_source_fact(NEW)) THEN RAISE EXCEPTION 'Current exact-shop financial authority required';END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'current_allocation') IS DISTINCT FROM (to_jsonb(OLD)-'current_allocation') OR NEW.current_allocation<>OLD.current_allocation+1 OR NEW.source_bound AND OLD.current_allocation>0 OR NOT EXISTS(SELECT 1 FROM transaction_allocations allocation WHERE allocation.entry_id=NEW.id AND allocation.workspace_id=NEW.workspace_id AND allocation.number=NEW.current_allocation) THEN RAISE EXCEPTION 'Only an explicit reconciled allocation can advance; original amount, date, reference and source are retained';END IF;
  RETURN NEW;
 END IF;
 IF NEW.recorded_by_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR NEW.current_allocation<>0 OR NEW.occurred_at>pp_transaction_time() THEN RAISE EXCEPTION 'Authenticated recording and actual source date required';END IF;
 IF NEW.bound_order_id IS NOT NULL THEN
  SELECT * INTO receipt FROM etsy_order_receipts WHERE workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.bound_order_id;
  IF receipt.id IS NULL AND NOT(NEW.bound_line_id IS NULL AND EXISTS(SELECT 1 FROM ebay_pilot_orders o WHERE o.order_id=NEW.bound_order_id AND o.workspace_id=NEW.workspace_id AND o.shop_id=NEW.shop_id)) THEN RAISE EXCEPTION 'Financial source belongs to this exact shop and imported receipt';END IF;
  IF NEW.bound_line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions WHERE id=NEW.bound_line_id AND workspace_id=NEW.workspace_id AND receipt_id=receipt.id) THEN RAISE EXCEPTION 'Financial line belongs to this exact purchased receipt';END IF;
 END IF;
 IF NEW.source_bound THEN
  IF NEW.bound_order_id IS NULL OR NEW.source NOT IN('etsy_receipt','expectation','pricing_estimate','etsy_refund','manual_refund','replacement_estimate','ebay_pilot') THEN RAISE EXCEPTION 'Canonical source facts need their exact order and supported retained source';END IF;
  IF NEW.source IN('expectation','pricing_estimate','replacement_estimate') AND NEW.status<>'estimate' THEN RAISE EXCEPTION 'A pricing or replacement approval is only an estimate, never an incurred charge';END IF;
  IF NEW.source IN('etsy_refund','manual_refund') THEN
   SELECT * INTO refund_execution FROM order_refund_executions WHERE id::text=NEW.source_snapshot->>'executionId' AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id AND order_id=NEW.bound_order_id;
   IF NEW.category<>'refund' OR NEW.status<>'confirmed' OR refund_execution.id IS NULL OR refund_execution.status<>'confirmed' OR refund_execution.external_reference<>NEW.reference OR refund_execution.amount_minor<>NEW.amount_minor OR refund_execution.currency<>NEW.currency OR refund_execution.divisor<>NEW.divisor OR refund_execution.completed_at IS DISTINCT FROM NEW.occurred_at OR (refund_execution.channel='etsy_manual')<>(NEW.source='etsy_refund') THEN RAISE EXCEPTION 'Only one exact confirmed PP037 refund reference has financial effect';END IF;
  END IF;
  IF NEW.source='etsy_receipt' AND NEW.category NOT IN('gross','discount','buyer_postage','other_income','tax') THEN RAISE EXCEPTION 'Receipt income facts cannot invent marketplace or supplier charges';END IF;
 ELSE
  IF NEW.source<>'ebay_pilot' AND (NEW.source NOT IN('supplier_statement','marketplace_statement','merchant_record') OR NEW.category NOT IN('marketplace_fee','supplier_production','supplier_postage','supplier_charge','reprint','other_cost','payout_in','payout_out','peppypress_service_charge') OR NEW.status='estimate' AND NEW.bound_order_id IS NULL) THEN RAISE EXCEPTION 'Manual financial records retain canonical receipt sources; payouts and service charges stay separate from merchant trading';END IF;
 END IF;
 IF NEW.category='reprint' THEN
  SELECT * INTO replacement_revision FROM customer_replacement_revisions WHERE id=NEW.replacement_revision_id AND workspace_id=NEW.workspace_id;
  SELECT customer_case.* INTO selected_case FROM customer_cases customer_case JOIN customer_replacements replacement ON replacement.case_id=customer_case.id AND replacement.workspace_id=customer_case.workspace_id WHERE replacement.id=replacement_revision.replacement_id AND customer_case.workspace_id=NEW.workspace_id;
  IF replacement_revision.id IS NULL OR selected_case.shop_id IS DISTINCT FROM NEW.shop_id OR selected_case.order_id IS DISTINCT FROM NEW.bound_order_id OR replacement_revision.snapshot->>'lineId' IS DISTINCT FROM NEW.bound_line_id::text OR NEW.component_key IS DISTINCT FROM 'reprint:'||replacement_revision.replacement_id::text OR NOT EXISTS(SELECT 1 FROM approval_requests approval WHERE approval.id=replacement_revision.approval_request_id AND approval.workspace_id=NEW.workspace_id AND approval.status='approved') THEN RAISE EXCEPTION 'Reprint cost pins the exact approved replacement proposal, original sale and line';END IF;
 ELSIF NEW.replacement_revision_id IS NOT NULL THEN RAISE EXCEPTION 'Only a reprint cost links a replacement revision';END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION pp_transaction_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_entry transaction_entries;selected_allocation transaction_allocations;selected_order orders;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial allocation revisions and their component breakdown are append only';END IF;
 IF TG_TABLE_NAME='transaction_allocations' THEN
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR selected_entry.category IN('payout_in','payout_out','peppypress_service_charge') OR NOT (pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR (selected_entry.source_bound AND selected_entry.bound_order_id IS NOT NULL AND selected_entry.current_allocation=0 AND pp058_ebay_source_fact(selected_entry))) OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR selected_entry.amount_minor IS NULL OR NEW.number<>selected_entry.current_allocation+1 OR selected_entry.source_bound AND selected_entry.current_allocation>0 THEN RAISE EXCEPTION 'Current shop authority and exact next allocation of a known charge required';END IF;
 ELSE
  SELECT * INTO selected_allocation FROM transaction_allocations WHERE id=NEW.allocation_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_entry FROM transaction_entries WHERE id=selected_allocation.entry_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO selected_order FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id;
  IF selected_entry.id IS NULL OR selected_entry.category IN('payout_in','payout_out','peppypress_service_charge') OR NOT (pp_transaction_authorised(NEW.workspace_id,selected_entry.shop_id) OR (selected_entry.source_bound AND selected_entry.bound_order_id IS NOT NULL AND selected_entry.current_allocation=0 AND pp058_ebay_source_fact(selected_entry))) OR selected_order.shop_id IS DISTINCT FROM selected_entry.shop_id OR NOT (EXISTS(SELECT 1 FROM etsy_order_receipts WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=selected_entry.shop_id) OR NEW.line_id IS NULL AND EXISTS(SELECT 1 FROM ebay_pilot_orders WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=selected_entry.shop_id)) THEN RAISE EXCEPTION 'Charge components must match the authorised shop and imported order';END IF;
  IF selected_allocation.number<>selected_entry.current_allocation+1 THEN RAISE EXCEPTION 'A committed allocation cannot gain components; create a new audited allocation revision';END IF;
  IF NEW.line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions line JOIN etsy_order_receipts receipt ON receipt.id=line.receipt_id AND receipt.workspace_id=line.workspace_id WHERE line.id=NEW.line_id AND line.workspace_id=NEW.workspace_id AND receipt.order_id=NEW.order_id) THEN RAISE EXCEPTION 'Allocated line belongs to this exact purchased receipt';END IF;
  IF selected_entry.source_bound AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id) THEN RAISE EXCEPTION 'Stable source identities cannot be reassigned';END IF;
  IF selected_entry.source='ebay_pilot' AND selected_entry.source_bound AND NEW.component_key<>selected_entry.component_key THEN RAISE EXCEPTION 'Retain the exact eBay purchased-line component identity'; END IF;
  IF selected_entry.category='supplier_charge' AND NEW.category NOT IN('supplier_production','supplier_postage') OR selected_entry.category<>'supplier_charge' AND NEW.category<>selected_entry.category THEN RAISE EXCEPTION 'A breakdown attributes the original cost category; combined supplier bills split only production and supplier postage';END IF;
  IF NEW.category='reprint' AND (NEW.order_id IS DISTINCT FROM selected_entry.bound_order_id OR NEW.line_id IS DISTINCT FROM selected_entry.bound_line_id OR NEW.component_key<>selected_entry.component_key) THEN RAISE EXCEPTION 'Reprint charges remain tied to their exact approved replacement';END IF;
 END IF;RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION pp_transaction_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Financial recording and allocation decisions are append only';END IF;
 IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.transaction_actor',true) OR NOT (pp_transaction_authorised(NEW.workspace_id,NEW.shop_id) OR NEW.event IN('source_recorded','entry_recorded') AND EXISTS(SELECT 1 FROM transaction_entries e WHERE e.id=NEW.entry_id AND e.workspace_id=NEW.workspace_id AND e.shop_id=NEW.shop_id AND pp058_ebay_source_fact(e))) OR NEW.event NOT IN('source_recorded','entry_recorded','record_confirmed','allocated','grant_created','grant_revoked') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Current authenticated exact-shop financial audit required';END IF;
 IF NEW.entry_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM transaction_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Financial history matches this exact shop and source entry';END IF;
 IF NEW.event IN('grant_created','grant_revoked') AND NOT pp_transaction_authorised(NEW.workspace_id,NEW.shop_id,true) THEN RAISE EXCEPTION 'Only owner records named financial authority';END IF;
 RETURN NEW;
END $$;
