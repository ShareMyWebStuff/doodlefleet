-- PP-009 is additive. No listings, plans, roles or memberships are fabricated
-- or changed. Proposed range items can exist without operational listings.
BEGIN;

-- CreateTable
CREATE TABLE "brand_briefs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content" JSONB NOT NULL DEFAULT '{}',
    "edit_revision" INTEGER NOT NULL DEFAULT 1,
    "current_accepted_version" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_briefs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_range_items" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(4000),
    "launch_priority" INTEGER,
    "formats" VARCHAR(4000),
    "variants" VARCHAR(4000),
    "rationale" VARCHAR(4000),
    "sales_channels" VARCHAR(4000),
    "delivery_countries" VARCHAR(4000),
    "listing_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_range_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_findings" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "basis" VARCHAR(16) NOT NULL,
    "statement" VARCHAR(4000) NOT NULL,
    "source" VARCHAR(4000),
    "url" VARCHAR(2048),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_name_checks" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "value" VARCHAR(4000) NOT NULL,
    "result" VARCHAR(4000) NOT NULL,
    "source" VARCHAR(4000),
    "url" VARCHAR(2048),
    "checked_by_id" TEXT NOT NULL,
    "checked_by_name" TEXT NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sequence" SERIAL NOT NULL,

    CONSTRAINT "brief_name_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_issues" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "range_item_id" TEXT,
    "kind" VARCHAR(24) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "assignee_id" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'open',
    "next_action" VARCHAR(2000) NOT NULL,
    "expected_evidence" VARCHAR(2000) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "task_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_issue_completions" (
    "id" TEXT NOT NULL,
    "issue_id" TEXT NOT NULL,
    "issue_version" INTEGER NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_issue_completions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_versions" (
    "brief_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source_revision" INTEGER NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "scope" VARCHAR(4000) NOT NULL,
    "change_summary" VARCHAR(4000) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changes_since_previous" JSONB NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "reviewer_name" TEXT NOT NULL,
    "authorized_by_id" TEXT,
    "authorized_at" TIMESTAMPTZ(6),
    "submitted_by_id" TEXT NOT NULL,
    "submitted_by_name" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_versions_pkey" PRIMARY KEY ("brief_id","version")
);

-- CreateTable
CREATE TABLE "brief_decisions" (
    "brief_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "comments" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_decisions_pkey" PRIMARY KEY ("brief_id","version")
);

-- CreateTable
CREATE TABLE "brief_events" (
    "id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "version" INTEGER,
    "event" VARCHAR(32) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sequence" SERIAL NOT NULL,

    CONSTRAINT "brief_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "brand_briefs_workspace_updated_idx" ON "brand_briefs"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "brand_briefs_id_workspace_key" ON "brand_briefs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_briefs_current_accepted_key" ON "brand_briefs"("id", "current_accepted_version");

-- CreateIndex
CREATE UNIQUE INDEX "brief_range_items_id_brief_workspace_key" ON "brief_range_items"("id", "brief_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brief_issues_task_id_key" ON "brief_issues"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "brief_issues_request_key" ON "brief_issues"("brief_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "brief_issues_task_workspace_key" ON "brief_issues"("task_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "brief_issue_completions_version_key" ON "brief_issue_completions"("issue_id", "issue_version");

-- CreateIndex
CREATE INDEX "brief_versions_workspace_reviewer_idx" ON "brief_versions"("workspace_id", "reviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "brief_versions_source_revision_key" ON "brief_versions"("brief_id", "source_revision");

-- AddForeignKey
ALTER TABLE "brand_briefs" ADD CONSTRAINT "brand_briefs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brand_briefs" ADD CONSTRAINT "brand_briefs_id_current_accepted_version_fkey" FOREIGN KEY ("id", "current_accepted_version") REFERENCES "brief_versions"("brief_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_range_items" ADD CONSTRAINT "brief_range_items_brief_id_workspace_id_fkey" FOREIGN KEY ("brief_id", "workspace_id") REFERENCES "brand_briefs"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_range_items" ADD CONSTRAINT "brief_range_items_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_findings" ADD CONSTRAINT "brief_findings_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "brand_briefs"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_name_checks" ADD CONSTRAINT "brief_name_checks_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "brand_briefs"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_brief_id_workspace_id_fkey" FOREIGN KEY ("brief_id", "workspace_id") REFERENCES "brand_briefs"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_range_item_id_brief_id_workspace_id_fkey" FOREIGN KEY ("range_item_id", "brief_id", "workspace_id") REFERENCES "brief_range_items"("id", "brief_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_issue_completions" ADD CONSTRAINT "brief_issue_completions_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "brief_issues"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_versions" ADD CONSTRAINT "brief_versions_brief_id_workspace_id_fkey" FOREIGN KEY ("brief_id", "workspace_id") REFERENCES "brand_briefs"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_decisions" ADD CONSTRAINT "brief_decisions_brief_id_version_fkey" FOREIGN KEY ("brief_id", "version") REFERENCES "brief_versions"("brief_id", "version") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "brief_events" ADD CONSTRAINT "brief_events_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "brand_briefs"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "brand_briefs" ADD CONSTRAINT "brand_briefs_revision_check" CHECK ("edit_revision" >= 1 AND jsonb_typeof("content") = 'object');
ALTER TABLE "brief_range_items" ADD CONSTRAINT "brief_range_items_priority_check" CHECK ("launch_priority" IS NULL OR "launch_priority" >= 1);
ALTER TABLE "brief_findings" ADD CONSTRAINT "brief_findings_type_check" CHECK ("type" IN ('buyer_observation','comparable_product','competitor_observation'));
ALTER TABLE "brief_findings" ADD CONSTRAINT "brief_findings_basis_check" CHECK ("basis" IN ('evidence','assumption'));
ALTER TABLE "brief_findings" ADD CONSTRAINT "brief_findings_source_check" CHECK ("basis" <> 'evidence' OR ("source" IS NOT NULL AND length(btrim("source")) > 0) OR ("url" IS NOT NULL AND length(btrim("url")) > 0));
ALTER TABLE "brief_name_checks" ADD CONSTRAINT "brief_name_checks_kind_check" CHECK ("kind" IN ('name','domain','social_handle'));
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_kind_check" CHECK ("kind" IN ('missing_asset','unresolved_right','open_decision'));
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_status_check" CHECK ("status" IN ('open','in_progress','waiting_on_client','blocked','completed'));
ALTER TABLE "brief_issues" ADD CONSTRAINT "brief_issues_version_check" CHECK ("version" >= 1);
ALTER TABLE "brief_issue_completions" ADD CONSTRAINT "brief_issue_completions_evidence_check" CHECK (length(btrim("evidence")) > 0);
ALTER TABLE "brief_versions" ADD CONSTRAINT "brief_versions_status_check" CHECK ("status" IN ('pending','changes_requested','accepted','superseded'));
ALTER TABLE "brief_versions" ADD CONSTRAINT "brief_versions_number_check" CHECK ("version" >= 1 AND "source_revision" >= 1);
ALTER TABLE "brief_versions" ADD CONSTRAINT "brief_versions_authorization_check" CHECK (("authorized_by_id" IS NULL) = ("authorized_at" IS NULL));
CREATE UNIQUE INDEX "brief_versions_pending_key" ON "brief_versions"("brief_id") WHERE "status" = 'pending';
ALTER TABLE "brief_decisions" ADD CONSTRAINT "brief_decisions_outcome_check" CHECK ("decision" IN ('accepted','changes_requested'));
ALTER TABLE "brief_decisions" ADD CONSTRAINT "brief_decisions_comments_check" CHECK ("decision" <> 'changes_requested' OR length(btrim("comments")) > 0);

CREATE FUNCTION "guard_brief_version"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.brief_id IS DISTINCT FROM OLD.brief_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
     NEW.version IS DISTINCT FROM OLD.version OR NEW.source_revision IS DISTINCT FROM OLD.source_revision OR
     NEW.scope IS DISTINCT FROM OLD.scope OR NEW.change_summary IS DISTINCT FROM OLD.change_summary OR
     NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.changes_since_previous IS DISTINCT FROM OLD.changes_since_previous OR
     NEW.submitted_by_id IS DISTINCT FROM OLD.submitted_by_id OR NEW.submitted_by_name IS DISTINCT FROM OLD.submitted_by_name OR
     NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
  THEN RAISE EXCEPTION 'Submitted brief snapshots are immutable'; END IF;
  IF OLD.status <> 'pending' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Terminal brief versions are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "brief_version_immutable" BEFORE UPDATE ON "brief_versions" FOR EACH ROW EXECUTE FUNCTION "guard_brief_version"();
COMMIT;
