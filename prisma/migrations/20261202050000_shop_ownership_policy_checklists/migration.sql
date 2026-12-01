BEGIN;

-- Additive only: preserve existing shops, provider connection states and all
-- earlier task, listing approval, service-plan and creative brief evidence.
-- CreateTable
CREATE TABLE "shop_checklists" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "market_label" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_checklists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_checklist_items" (
    "id" TEXT NOT NULL,
    "checklist_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "source_id" VARCHAR(5) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "details" JSONB NOT NULL DEFAULT '{}',
    "external_service" VARCHAR(200),
    "external_url" VARCHAR(2048),
    "reviewer_id" TEXT,
    "reviewer_name" TEXT,
    "current_accepted_version" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_checklist_versions" (
    "item_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source_revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "reviewer_id" TEXT NOT NULL,
    "reviewer_name" TEXT NOT NULL,
    "disposition" VARCHAR(20) NOT NULL,
    "completion_date" DATE NOT NULL,
    "evidence_reference" VARCHAR(240),
    "not_applicable_reason" VARCHAR(1000),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_checklist_versions_pkey" PRIMARY KEY ("item_id","version")
);

-- CreateTable
CREATE TABLE "shop_checklist_decisions" (
    "item_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "comments" VARCHAR(4000) NOT NULL DEFAULT '',
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_checklist_decisions_pkey" PRIMARY KEY ("item_id","version")
);

-- CreateTable
CREATE TABLE "shop_checklist_events" (
    "id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "version" INTEGER,
    "event" VARCHAR(60) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_checklist_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_checklists_workspace_idx" ON "shop_checklists"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_checklists_shop_market_key" ON "shop_checklists"("shop_id", "market");

-- CreateIndex
CREATE UNIQUE INDEX "shop_checklists_scope_key" ON "shop_checklists"("id", "shop_id", "workspace_id", "market");

-- CreateIndex
CREATE INDEX "shop_checklist_items_reviewer_idx" ON "shop_checklist_items"("workspace_id", "reviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_checklist_items_source_key" ON "shop_checklist_items"("checklist_id", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_checklist_versions_revision_key" ON "shop_checklist_versions"("item_id", "source_revision");

-- CreateIndex
CREATE INDEX "shop_checklist_events_item_idx" ON "shop_checklist_events"("item_id", "created_at");

-- AddForeignKey
ALTER TABLE "shop_checklists" ADD CONSTRAINT "shop_checklists_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklists" ADD CONSTRAINT "shop_checklists_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklist_items" ADD CONSTRAINT "shop_checklist_items_checklist_id_shop_id_workspace_id_mar_fkey" FOREIGN KEY ("checklist_id", "shop_id", "workspace_id", "market") REFERENCES "shop_checklists"("id", "shop_id", "workspace_id", "market") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklist_items" ADD CONSTRAINT "shop_checklist_items_id_current_accepted_version_fkey" FOREIGN KEY ("id", "current_accepted_version") REFERENCES "shop_checklist_versions"("item_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklist_versions" ADD CONSTRAINT "shop_checklist_versions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "shop_checklist_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklist_decisions" ADD CONSTRAINT "shop_checklist_decisions_item_id_version_fkey" FOREIGN KEY ("item_id", "version") REFERENCES "shop_checklist_versions"("item_id", "version") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "shop_checklist_events" ADD CONSTRAINT "shop_checklist_events_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "shop_checklist_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "shop_checklists" ADD CONSTRAINT "shop_checklists_market_check" CHECK ("market" ~ '^[A-Z]{2}$');
ALTER TABLE "shop_checklist_items" ADD CONSTRAINT "shop_checklist_items_source_check" CHECK ("source_id" IN ('04.01','04.02','04.04','04.05','04.07','04.09'));
ALTER TABLE "shop_checklist_items" ADD CONSTRAINT "shop_checklist_items_revision_check" CHECK ("revision" >= 1 AND jsonb_typeof("details") = 'object');
ALTER TABLE "shop_checklist_items" ADD CONSTRAINT "shop_checklist_items_reviewer_check" CHECK (("reviewer_id" IS NULL) = ("reviewer_name" IS NULL));
ALTER TABLE "shop_checklist_versions" ADD CONSTRAINT "shop_checklist_versions_number_check" CHECK ("version" >= 1 AND "source_revision" >= 1 AND jsonb_typeof("snapshot") = 'object');
ALTER TABLE "shop_checklist_versions" ADD CONSTRAINT "shop_checklist_versions_status_check" CHECK ("status" IN ('pending','accepted','changes_requested','superseded'));
ALTER TABLE "shop_checklist_versions" ADD CONSTRAINT "shop_checklist_versions_disposition_check" CHECK ("disposition" IN ('completed','not_applicable'));
ALTER TABLE "shop_checklist_versions" ADD CONSTRAINT "shop_checklist_versions_evidence_check" CHECK (("disposition" <> 'completed' OR ("evidence_reference" IS NOT NULL AND length(btrim("evidence_reference")) > 0)) AND ("disposition" <> 'not_applicable' OR ("not_applicable_reason" IS NOT NULL AND length(btrim("not_applicable_reason")) > 0)));
CREATE UNIQUE INDEX "shop_checklist_versions_pending_key" ON "shop_checklist_versions"("item_id") WHERE "status" = 'pending';
ALTER TABLE "shop_checklist_decisions" ADD CONSTRAINT "shop_checklist_decisions_outcome_check" CHECK ("decision" IN ('accepted','changes_requested'));
ALTER TABLE "shop_checklist_decisions" ADD CONSTRAINT "shop_checklist_decisions_comments_check" CHECK ("decision" <> 'changes_requested' OR length(btrim("comments")) > 0);

CREATE FUNCTION "guard_shop_checklist_version"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
  THEN RAISE EXCEPTION 'Submitted shop checklist evidence is immutable'; END IF;
  IF OLD.status <> 'pending' AND NEW IS DISTINCT FROM OLD
  THEN RAISE EXCEPTION 'Terminal shop checklist reviews are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "shop_checklist_version_immutable" BEFORE UPDATE ON "shop_checklist_versions" FOR EACH ROW EXECUTE FUNCTION "guard_shop_checklist_version"();

CREATE FUNCTION "guard_shop_checklist_item_scope"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.checklist_id IS DISTINCT FROM OLD.checklist_id OR
     NEW.shop_id IS DISTINCT FROM OLD.shop_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
     NEW.market IS DISTINCT FROM OLD.market OR NEW.source_id IS DISTINCT FROM OLD.source_id
  THEN RAISE EXCEPTION 'A shop checklist item cannot move to a different shop, market or checklist source'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "shop_checklist_item_scope_immutable" BEFORE UPDATE ON "shop_checklist_items" FOR EACH ROW EXECUTE FUNCTION "guard_shop_checklist_item_scope"();

CREATE FUNCTION "guard_shop_checklist_decision"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Shop checklist decisions are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "shop_checklist_decision_immutable" BEFORE UPDATE ON "shop_checklist_decisions" FOR EACH ROW EXECUTE FUNCTION "guard_shop_checklist_decision"();

COMMIT;
