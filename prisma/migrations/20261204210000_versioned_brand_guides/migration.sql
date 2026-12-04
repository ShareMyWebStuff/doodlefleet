-- CreateTable
CREATE TABLE "workspace_brand_guides" (
    "workspace_id" TEXT NOT NULL,
    "latest_version" INTEGER NOT NULL DEFAULT 0,
    "current_version_id" UUID,

    CONSTRAINT "workspace_brand_guides_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "brand_guide_versions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "dated_on" DATE NOT NULL,
    "content" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "change_summary" VARCHAR(4000) NOT NULL,
    "changes" JSONB NOT NULL,
    "base_current_version_id" UUID,
    "prepared_by_id" TEXT NOT NULL,
    "prepared_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_assets" (
    "id" UUID NOT NULL,
    "guide_version_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "asset_version_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "rights_revision_id" TEXT,
    "uses" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "brand_guide_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_asset_clearances" (
    "sequence" SERIAL NOT NULL,
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "asset_version_id" UUID NOT NULL,
    "artwork_id" TEXT NOT NULL,
    "rights_revision_id" TEXT NOT NULL,
    "uses" JSONB NOT NULL,
    "reference" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_asset_clearances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_reviews" (
    "version_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "reviewer_id" TEXT NOT NULL,
    "reviewer_name" TEXT NOT NULL,
    "authorized_by_id" TEXT,
    "authorized_at" TIMESTAMPTZ(6),
    "submitted_by_id" TEXT NOT NULL,
    "submitted_by_name" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by_id" TEXT,
    "decided_by_name" TEXT,
    "decided_at" TIMESTAMPTZ(6),
    "reason" VARCHAR(4000),

    CONSTRAINT "brand_guide_reviews_pkey" PRIMARY KEY ("version_id")
);

-- CreateTable
CREATE TABLE "brand_guide_work_bindings" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "subject_kind" VARCHAR(24) NOT NULL,
    "subject_id" TEXT NOT NULL,
    "guide_version_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "adopted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_work_bindings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_uses" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "subject_kind" VARCHAR(24) NOT NULL,
    "subject_id" TEXT NOT NULL,
    "subject_version" VARCHAR(240) NOT NULL,
    "guide_version_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "approved_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_uses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_draft_reviews" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "guide_version_id" UUID NOT NULL,
    "listing_id" TEXT NOT NULL,
    "previous_guide_version_id" UUID,
    "task_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_draft_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_guide_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID,
    "action" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "request_key" UUID,
    "request_fingerprint" VARCHAR(64),
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_guide_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspace_brand_guides_current_version_id_key" ON "workspace_brand_guides"("current_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_brand_guides_current_scope_key" ON "workspace_brand_guides"("current_version_id", "workspace_id");

-- CreateIndex
CREATE INDEX "brand_guide_versions_workspace_created_idx" ON "brand_guide_versions"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_versions_scope_key" ON "brand_guide_versions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_versions_number_key" ON "brand_guide_versions"("workspace_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_assets_version_key" ON "brand_guide_assets"("guide_version_id", "asset_version_id");

-- CreateIndex
CREATE INDEX "brand_guide_clearances_asset_created_idx" ON "brand_guide_asset_clearances"("workspace_id", "asset_version_id", "created_at");

-- CreateIndex
CREATE INDEX "brand_guide_reviews_reviewer_idx" ON "brand_guide_reviews"("workspace_id", "reviewer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_reviews_scope_key" ON "brand_guide_reviews"("version_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_bindings_subject_key" ON "brand_guide_work_bindings"("workspace_id", "subject_kind", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_uses_subject_version_key" ON "brand_guide_uses"("workspace_id", "subject_kind", "subject_id", "subject_version");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_draft_reviews_task_id_key" ON "brand_guide_draft_reviews"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_draft_reviews_task_scope_key" ON "brand_guide_draft_reviews"("task_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_draft_reviews_listing_key" ON "brand_guide_draft_reviews"("workspace_id", "guide_version_id", "listing_id");

-- CreateIndex
CREATE INDEX "brand_guide_events_workspace_created_idx" ON "brand_guide_events"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "brand_guide_events_request_key" ON "brand_guide_events"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_rights_scope_key" ON "artwork_rights_revisions"("id", "version_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "workspace_brand_guides" ADD CONSTRAINT "workspace_brand_guides_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_brand_guides" ADD CONSTRAINT "workspace_brand_guides_current_version_id_workspace_id_fkey" FOREIGN KEY ("current_version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_versions" ADD CONSTRAINT "brand_guide_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_assets" ADD CONSTRAINT "brand_guide_assets_guide_version_id_workspace_id_fkey" FOREIGN KEY ("guide_version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_assets" ADD CONSTRAINT "brand_guide_assets_asset_version_id_artwork_id_workspace_i_fkey" FOREIGN KEY ("asset_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_assets" ADD CONSTRAINT "brand_guide_assets_rights_revision_id_asset_version_id_wor_fkey" FOREIGN KEY ("rights_revision_id", "asset_version_id", "workspace_id") REFERENCES "artwork_rights_revisions"("id", "version_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_asset_clearances" ADD CONSTRAINT "brand_guide_asset_clearances_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_asset_clearances" ADD CONSTRAINT "brand_guide_asset_clearances_asset_version_id_artwork_id_w_fkey" FOREIGN KEY ("asset_version_id", "artwork_id", "workspace_id") REFERENCES "artwork_versions"("id", "artwork_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_asset_clearances" ADD CONSTRAINT "brand_guide_asset_clearances_rights_revision_id_asset_vers_fkey" FOREIGN KEY ("rights_revision_id", "asset_version_id", "workspace_id") REFERENCES "artwork_rights_revisions"("id", "version_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_reviews" ADD CONSTRAINT "brand_guide_reviews_version_id_workspace_id_fkey" FOREIGN KEY ("version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_work_bindings" ADD CONSTRAINT "brand_guide_work_bindings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_work_bindings" ADD CONSTRAINT "brand_guide_work_bindings_guide_version_id_workspace_id_fkey" FOREIGN KEY ("guide_version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_uses" ADD CONSTRAINT "brand_guide_uses_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_uses" ADD CONSTRAINT "brand_guide_uses_guide_version_id_workspace_id_fkey" FOREIGN KEY ("guide_version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_draft_reviews" ADD CONSTRAINT "brand_guide_draft_reviews_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_draft_reviews" ADD CONSTRAINT "brand_guide_draft_reviews_guide_version_id_workspace_id_fkey" FOREIGN KEY ("guide_version_id", "workspace_id") REFERENCES "brand_guide_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_draft_reviews" ADD CONSTRAINT "brand_guide_draft_reviews_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_guide_events" ADD CONSTRAINT "brand_guide_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- Historical guide material and exact approval-use records are append-only.
CREATE FUNCTION peppypress_brand_guide_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Brand guide evidence is immutable; prepare a new revision';
END $$;
CREATE TRIGGER brand_guide_versions_immutable BEFORE UPDATE OR DELETE ON brand_guide_versions FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_immutable();
CREATE TRIGGER brand_guide_assets_immutable BEFORE UPDATE OR DELETE ON brand_guide_assets FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_immutable();
CREATE TRIGGER brand_guide_clearances_immutable BEFORE UPDATE OR DELETE ON brand_guide_asset_clearances FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_immutable();
CREATE TRIGGER brand_guide_uses_immutable BEFORE UPDATE OR DELETE ON brand_guide_uses FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_immutable();
CREATE TRIGGER brand_guide_events_immutable BEFORE UPDATE OR DELETE ON brand_guide_events FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_immutable();
CREATE FUNCTION peppypress_brand_guide_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Terminal brand guide decisions are immutable';
  END IF;
  IF NEW.version_id <> OLD.version_id OR NEW.workspace_id <> OLD.workspace_id OR NEW.submitted_by_id <> OLD.submitted_by_id OR NEW.submitted_by_name <> OLD.submitted_by_name OR NEW.submitted_at <> OLD.submitted_at THEN
    RAISE EXCEPTION 'The submitted brand guide review cannot be rewritten';
  END IF;
  IF NEW.status NOT IN ('pending','published','changes_requested','superseded') THEN
    RAISE EXCEPTION 'Invalid brand guide review outcome';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brand_guide_review_guard BEFORE UPDATE OR DELETE ON brand_guide_reviews FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_review_guard();
CREATE FUNCTION peppypress_brand_guide_current_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM brand_guide_reviews r JOIN brand_guide_versions v ON v.id = r.version_id AND v.workspace_id = r.workspace_id
    WHERE r.version_id = NEW.current_version_id AND r.workspace_id = NEW.workspace_id AND r.status = 'published' AND r.decided_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'The current brand guide must be a published exact revision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brand_guide_current_guard BEFORE INSERT OR UPDATE ON workspace_brand_guides FOR EACH ROW EXECUTE FUNCTION peppypress_brand_guide_current_guard();
ALTER TABLE brand_guide_versions ADD CONSTRAINT brand_guide_versions_positive_number CHECK (number > 0);
