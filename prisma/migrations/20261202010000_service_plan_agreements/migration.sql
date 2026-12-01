-- PP-008 adds explicit engagement assignments and versioned commercial terms.
-- No existing engagement, workspace, role or intake grant is changed/seeded.
BEGIN;

-- CreateTable
CREATE TABLE "service_representative_grants" (
    "engagement_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'operator-cli',
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "service_representative_grants_pkey" PRIMARY KEY ("engagement_id")
);

-- CreateTable
CREATE TABLE "service_plans" (
    "engagement_id" TEXT NOT NULL,
    "current_accepted_version" INTEGER,

    CONSTRAINT "service_plans_pkey" PRIMARY KEY ("engagement_id")
);

-- CreateTable
CREATE TABLE "service_plan_versions" (
    "engagement_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "edit_revision" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(24) NOT NULL DEFAULT 'draft',
    "terms" JSONB NOT NULL,
    "change_request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_plan_versions_pkey" PRIMARY KEY ("engagement_id","version")
);

-- CreateTable
CREATE TABLE "service_plan_submissions" (
    "engagement_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_plan_submissions_pkey" PRIMARY KEY ("engagement_id","version")
);

-- CreateTable
CREATE TABLE "service_plan_decisions" (
    "engagement_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_plan_decisions_pkey" PRIMARY KEY ("engagement_id","version")
);

-- CreateTable
CREATE TABLE "service_plan_changes" (
    "id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "base_version" INTEGER NOT NULL,
    "proposed_work" VARCHAR(4000) NOT NULL,
    "fee_effect" VARCHAR(4000) NOT NULL,
    "allowance_effect" VARCHAR(4000) NOT NULL,
    "date_effect" VARCHAR(4000) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'open',
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_version" INTEGER,

    CONSTRAINT "service_plan_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_plan_events" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "version" INTEGER,
    "event" VARCHAR(32) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_plan_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_representative_grants_user_active_idx" ON "service_representative_grants"("user_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "service_plans_current_accepted_key" ON "service_plans"("engagement_id", "current_accepted_version");

-- CreateIndex
CREATE UNIQUE INDEX "service_plan_changes_request_key" ON "service_plan_changes"("engagement_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "service_plan_changes_id_engagement_key" ON "service_plan_changes"("id", "engagement_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_plan_changes_accepted_version_key" ON "service_plan_changes"("engagement_id", "accepted_version");

-- CreateIndex
CREATE INDEX "service_plan_events_engagement_sequence_idx" ON "service_plan_events"("engagement_id", "sequence");

-- AddForeignKey
ALTER TABLE "service_representative_grants" ADD CONSTRAINT "service_representative_grants_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_representative_grants" ADD CONSTRAINT "service_representative_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_engagement_id_current_accepted_version_fkey" FOREIGN KEY ("engagement_id", "current_accepted_version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_versions" ADD CONSTRAINT "service_plan_versions_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_plans"("engagement_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_versions" ADD CONSTRAINT "service_plan_versions_change_request_id_engagement_id_fkey" FOREIGN KEY ("change_request_id", "engagement_id") REFERENCES "service_plan_changes"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_submissions" ADD CONSTRAINT "service_plan_submissions_engagement_id_version_fkey" FOREIGN KEY ("engagement_id", "version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_decisions" ADD CONSTRAINT "service_plan_decisions_engagement_id_version_fkey" FOREIGN KEY ("engagement_id", "version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_changes" ADD CONSTRAINT "service_plan_changes_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_plans"("engagement_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_changes" ADD CONSTRAINT "service_plan_changes_engagement_id_base_version_fkey" FOREIGN KEY ("engagement_id", "base_version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_changes" ADD CONSTRAINT "service_plan_changes_engagement_id_accepted_version_fkey" FOREIGN KEY ("engagement_id", "accepted_version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_plan_events" ADD CONSTRAINT "service_plan_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "service_plan_versions" ADD CONSTRAINT "service_plan_versions_number_check" CHECK ("version" >= 1 AND "edit_revision" >= 1);
ALTER TABLE "service_plan_versions" ADD CONSTRAINT "service_plan_versions_status_check" CHECK ("status" IN ('draft','pending','changes_requested','accepted','superseded'));
ALTER TABLE "service_plan_versions" ADD CONSTRAINT "service_plan_versions_terms_check" CHECK (jsonb_typeof("terms") = 'object');
CREATE UNIQUE INDEX "service_plan_versions_pending_key" ON "service_plan_versions"("engagement_id") WHERE "status" = 'pending';
ALTER TABLE "service_plan_submissions" ADD CONSTRAINT "service_plan_submissions_evidence_check" CHECK (length(btrim("evidence")) > 0);
ALTER TABLE "service_plan_decisions" ADD CONSTRAINT "service_plan_decisions_evidence_check" CHECK (length(btrim("evidence")) > 0);
ALTER TABLE "service_plan_decisions" ADD CONSTRAINT "service_plan_decisions_outcome_check" CHECK ("decision" IN ('accepted','changes_requested'));
ALTER TABLE "service_plan_changes" ADD CONSTRAINT "service_plan_changes_status_check" CHECK (("status" = 'open' AND "accepted_version" IS NULL) OR ("status" = 'accepted' AND "accepted_version" IS NOT NULL));

-- Freeze submitted terms even if a later application accidentally attempts a
-- direct update. Status/updated_at may change while pending; terminal records
-- and their submitted commercial wording remain immutable.
CREATE FUNCTION "guard_service_plan_version"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
    NEW.engagement_id IS DISTINCT FROM OLD.engagement_id OR NEW.version IS DISTINCT FROM OLD.version OR
    NEW.edit_revision IS DISTINCT FROM OLD.edit_revision OR NEW.terms IS DISTINCT FROM OLD.terms OR
    NEW.change_request_id IS DISTINCT FROM OLD.change_request_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN RAISE EXCEPTION 'Submitted service plan terms are immutable'; END IF;
  IF OLD.status IN ('accepted','changes_requested','superseded') AND NEW IS DISTINCT FROM OLD
    THEN RAISE EXCEPTION 'Terminal service plan versions are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "service_plan_version_immutable" BEFORE UPDATE ON "service_plan_versions" FOR EACH ROW EXECUTE FUNCTION "guard_service_plan_version"();

COMMIT;
