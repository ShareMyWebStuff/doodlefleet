BEGIN;

-- CreateTable
CREATE TABLE "shop_configurations" (
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "channel" VARCHAR(40) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "content" JSONB NOT NULL,
    "group_revisions" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_configurations_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "shop_channel_confirmations" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "group" VARCHAR(24) NOT NULL,
    "channel" VARCHAR(40) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "configuration_revision" INTEGER NOT NULL,
    "confirmation_date" DATE NOT NULL,
    "reference" VARCHAR(240) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_channel_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_buyer_reviews" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "device" VARCHAR(8) NOT NULL,
    "channel" VARCHAR(40) NOT NULL,
    "shop_url" VARCHAR(2048) NOT NULL,
    "review_date" DATE NOT NULL,
    "outcome" VARCHAR(12) NOT NULL,
    "issues" VARCHAR(4000),
    "next_action" VARCHAR(2000),
    "configuration_revision" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "follow_up_to_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_buyer_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_setup_events" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "event" VARCHAR(32) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_setup_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shop_configurations_scope_key" ON "shop_configurations"("shop_id", "workspace_id");

-- CreateIndex
CREATE INDEX "shop_channel_confirmations_shop_group_idx" ON "shop_channel_confirmations"("shop_id", "group", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "shop_channel_confirmations_request_key" ON "shop_channel_confirmations"("shop_id", "request_key");

-- CreateIndex
CREATE INDEX "shop_buyer_reviews_shop_recorded_idx" ON "shop_buyer_reviews"("shop_id", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "shop_buyer_reviews_request_key" ON "shop_buyer_reviews"("shop_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "shop_buyer_reviews_scope_key" ON "shop_buyer_reviews"("id", "shop_id", "workspace_id", "device");

-- CreateIndex
CREATE INDEX "shop_setup_events_shop_created_idx" ON "shop_setup_events"("shop_id", "created_at");

-- AddForeignKey
ALTER TABLE "shop_configurations" ADD CONSTRAINT "shop_configurations_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_channel_confirmations" ADD CONSTRAINT "shop_channel_confirmations_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_follow_up_to_id_shop_id_workspace_id_de_fkey" FOREIGN KEY ("follow_up_to_id", "shop_id", "workspace_id", "device") REFERENCES "shop_buyer_reviews"("id", "shop_id", "workspace_id", "device") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_setup_events" ADD CONSTRAINT "shop_setup_events_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "shop_configurations" ADD CONSTRAINT "shop_configurations_content_check" CHECK ("revision" >= 1 AND jsonb_typeof("content") = 'object' AND jsonb_typeof("group_revisions") = 'object');
ALTER TABLE "shop_configurations" ADD CONSTRAINT "shop_configurations_channel_check" CHECK ("channel" ~ '^[a-z0-9][a-z0-9_-]{0,39}$');
ALTER TABLE "shop_channel_confirmations" ADD CONSTRAINT "shop_channel_confirmations_group_check" CHECK ("group" IN ('sections','branding','about','policies','delivery','product_options'));
ALTER TABLE "shop_channel_confirmations" ADD CONSTRAINT "shop_channel_confirmations_fingerprint_check" CHECK ("fingerprint" ~ '^[a-f0-9]{64}$' AND "configuration_revision" >= 1);
ALTER TABLE "shop_channel_confirmations" ADD CONSTRAINT "shop_channel_confirmations_reference_check" CHECK (length(btrim("reference")) > 0 AND position(chr(10) in "reference") = 0 AND position(chr(13) in "reference") = 0);
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_device_check" CHECK ("device" IN ('desktop','mobile'));
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_outcome_check" CHECK ("outcome" IN ('passed','issues'));
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_fingerprint_check" CHECK ("fingerprint" ~ '^[a-f0-9]{64}$' AND "configuration_revision" >= 1);
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_issue_evidence_check" CHECK ("outcome" <> 'issues' OR ("issues" IS NOT NULL AND length(btrim("issues")) > 0 AND "next_action" IS NOT NULL AND length(btrim("next_action")) > 0));
ALTER TABLE "shop_buyer_reviews" ADD CONSTRAINT "shop_buyer_reviews_follow_up_check" CHECK ("follow_up_to_id" IS NULL OR "follow_up_to_id" <> "id");

CREATE FUNCTION "guard_shop_configuration_scope"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.shop_id IS DISTINCT FROM OLD.shop_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
  THEN RAISE EXCEPTION 'Shop configuration cannot move to another shop or workspace'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "shop_configuration_scope_immutable" BEFORE UPDATE ON "shop_configurations" FOR EACH ROW EXECUTE FUNCTION "guard_shop_configuration_scope"();

CREATE FUNCTION "guard_shop_setup_evidence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Shop setup evidence and audit records are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "shop_channel_confirmation_immutable" BEFORE UPDATE ON "shop_channel_confirmations" FOR EACH ROW EXECUTE FUNCTION "guard_shop_setup_evidence"();
CREATE TRIGGER "shop_buyer_review_immutable" BEFORE UPDATE ON "shop_buyer_reviews" FOR EACH ROW EXECUTE FUNCTION "guard_shop_setup_evidence"();
CREATE TRIGGER "shop_setup_event_immutable" BEFORE UPDATE ON "shop_setup_events" FOR EACH ROW EXECUTE FUNCTION "guard_shop_setup_evidence"();

COMMIT;
