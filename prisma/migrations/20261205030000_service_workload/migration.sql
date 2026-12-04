-- CreateTable
CREATE TABLE "service_effort" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "operator_id" TEXT NOT NULL,
    "operator_name" TEXT NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(160) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_effort_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_effort_revisions" (
    "id" UUID NOT NULL,
    "effort_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "work_date" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "activity" VARCHAR(16) NOT NULL,
    "revision_count" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(4000) NOT NULL,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_effort_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_internal_rates" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "operator_id" TEXT NOT NULL,
    "operator_name" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "hourly_minor" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_internal_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_procedures" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_procedures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_procedure_versions" (
    "id" UUID NOT NULL,
    "procedure_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content" VARCHAR(20000) NOT NULL,
    "change_summary" VARCHAR(2000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_procedure_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_quality_reviews" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "procedure_version_id" UUID,
    "task_id" TEXT,
    "reviewed_date" DATE NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "findings" VARCHAR(4000) NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "reviewer_name" TEXT NOT NULL,
    "follow_up_owner_id" TEXT,
    "follow_up_due_date" DATE,
    "follow_up_action" VARCHAR(2000),
    "follow_up_task_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_quality_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_revenue_allocations" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "agreement_version" INTEGER NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(160) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_revenue_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_workload_events" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "subject_id" VARCHAR(200) NOT NULL,
    "version" INTEGER,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(16) NOT NULL DEFAULT 'confirmed',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_workload_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_cover_lead_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "task_ids" JSONB NOT NULL,
    "procedure_version_ids" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_cover_lead_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_covers" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "lead_grant_id" UUID,
    "operator_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "reason" VARCHAR(2000) NOT NULL,
    "task_ids" JSONB NOT NULL,
    "procedure_version_ids" JSONB NOT NULL,
    "handover" JSONB NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_covers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_cover_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "cover_id" UUID,
    "lead_grant_id" UUID,
    "action" VARCHAR(48) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "details" JSONB NOT NULL,
    "outcome" VARCHAR(16) NOT NULL DEFAULT 'confirmed',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_cover_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_effort_operator_idx" ON "service_effort"("workspace_id", "operator_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_effort_scope_key" ON "service_effort"("id", "engagement_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_effort_operator_reference_key" ON "service_effort"("engagement_id", "operator_id", "reference_key");

-- CreateIndex
CREATE INDEX "service_effort_revisions_date_idx" ON "service_effort_revisions"("engagement_id", "work_date", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "service_effort_revisions_number_key" ON "service_effort_revisions"("effort_id", "number");

-- CreateIndex
CREATE INDEX "service_internal_rates_date_idx" ON "service_internal_rates"("engagement_id", "currency", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "service_internal_rates_effective_key" ON "service_internal_rates"("engagement_id", "operator_id", "currency", "effective_from");

-- CreateIndex
CREATE INDEX "service_procedures_date_idx" ON "service_procedures"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "service_procedures_scope_key" ON "service_procedures"("id", "engagement_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_procedure_versions_scope_key" ON "service_procedure_versions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_procedure_versions_number_key" ON "service_procedure_versions"("procedure_id", "number");

-- CreateIndex
CREATE INDEX "service_quality_reviews_date_idx" ON "service_quality_reviews"("workspace_id", "reviewed_date");

-- CreateIndex
CREATE INDEX "service_revenue_allocations_date_idx" ON "service_revenue_allocations"("engagement_id", "period_start", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "service_revenue_allocations_reference_key" ON "service_revenue_allocations"("engagement_id", "reference_key");

-- CreateIndex
CREATE UNIQUE INDEX "service_workload_events_request_key" ON "service_workload_events"("engagement_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_cover_lead_grants_request_key" ON "workspace_cover_lead_grants"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "workspace_covers_access_idx" ON "workspace_covers"("workspace_id", "operator_id", "starts_at", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_covers_request_key" ON "workspace_covers"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_cover_events_request_key" ON "workspace_cover_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "service_effort" ADD CONSTRAINT "service_effort_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_effort" ADD CONSTRAINT "service_effort_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_effort" ADD CONSTRAINT "service_effort_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_effort_revisions" ADD CONSTRAINT "service_effort_revisions_effort_id_engagement_id_workspace_fkey" FOREIGN KEY ("effort_id", "engagement_id", "workspace_id") REFERENCES "service_effort"("id", "engagement_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_internal_rates" ADD CONSTRAINT "service_internal_rates_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_internal_rates" ADD CONSTRAINT "service_internal_rates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_procedures" ADD CONSTRAINT "service_procedures_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_procedures" ADD CONSTRAINT "service_procedures_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_procedure_versions" ADD CONSTRAINT "service_procedure_versions_procedure_id_engagement_id_work_fkey" FOREIGN KEY ("procedure_id", "engagement_id", "workspace_id") REFERENCES "service_procedures"("id", "engagement_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_quality_reviews" ADD CONSTRAINT "service_quality_reviews_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_quality_reviews" ADD CONSTRAINT "service_quality_reviews_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_quality_reviews" ADD CONSTRAINT "service_quality_reviews_procedure_version_id_workspace_id_fkey" FOREIGN KEY ("procedure_version_id", "workspace_id") REFERENCES "service_procedure_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_quality_reviews" ADD CONSTRAINT "service_quality_reviews_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_quality_reviews" ADD CONSTRAINT "service_quality_reviews_follow_up_task_id_workspace_id_fkey" FOREIGN KEY ("follow_up_task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_revenue_allocations" ADD CONSTRAINT "service_revenue_allocations_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_revenue_allocations" ADD CONSTRAINT "service_revenue_allocations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_workload_events" ADD CONSTRAINT "service_workload_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_workload_events" ADD CONSTRAINT "service_workload_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_cover_lead_grants" ADD CONSTRAINT "workspace_cover_lead_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_cover_lead_grants" ADD CONSTRAINT "workspace_cover_lead_grants_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_covers" ADD CONSTRAINT "workspace_covers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_covers" ADD CONSTRAINT "workspace_covers_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_covers" ADD CONSTRAINT "workspace_covers_lead_grant_id_fkey" FOREIGN KEY ("lead_grant_id") REFERENCES "workspace_cover_lead_grants"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_cover_events" ADD CONSTRAINT "workspace_cover_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_cover_events" ADD CONSTRAINT "workspace_cover_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- PP057 records retain the exact merchant, work and actor; edits append versions.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_source_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (kind=''service_quality'' AND checklist_source_id=''16.03''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_related_record_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR kind=''service_quality'')';
END $$;
ALTER TABLE service_effort ADD CONSTRAINT service_effort_revision_value CHECK(current_revision>0);
ALTER TABLE service_effort_revisions ADD CONSTRAINT service_effort_revisions_values CHECK(number>0 AND minutes BETWEEN 1 AND 1440 AND activity IN('routine','revision','exception') AND revision_count>=0 AND (activity='revision' OR revision_count=0));
ALTER TABLE service_internal_rates ADD CONSTRAINT service_internal_rates_values CHECK(hourly_minor>=0 AND currency ~ '^[A-Z]{3}$');
ALTER TABLE service_procedures ADD CONSTRAINT service_procedures_version_value CHECK(current_version>0);
ALTER TABLE service_procedure_versions ADD CONSTRAINT service_procedure_versions_number_value CHECK(number>0 AND length(btrim(content))>0);
ALTER TABLE service_quality_reviews ADD CONSTRAINT service_quality_reviews_values CHECK(outcome IN('pass','findings') AND (procedure_version_id IS NOT NULL OR task_id IS NOT NULL) AND ((outcome='pass' AND follow_up_owner_id IS NULL AND follow_up_due_date IS NULL AND follow_up_action IS NULL AND follow_up_task_id IS NULL) OR (outcome='findings' AND follow_up_owner_id IS NOT NULL AND follow_up_due_date IS NOT NULL AND length(btrim(follow_up_action))>0 AND follow_up_task_id IS NOT NULL)));
ALTER TABLE service_revenue_allocations ADD CONSTRAINT service_revenue_allocations_values CHECK(agreement_version>0 AND amount_minor>=0 AND period_end>=period_start AND currency ~ '^[A-Z]{3}$' AND divisor IN(1,10,100,1000,10000));
ALTER TABLE service_workload_events ADD CONSTRAINT service_workload_events_values CHECK(outcome='confirmed' AND fingerprint ~ '^[a-f0-9]{64}$');

CREATE FUNCTION pp057_workload_scope(engagement_value text,workspace_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM service_engagements e JOIN workspaces w ON w.id=e.workspace_id AND w.owner_id=e.merchant_user_id JOIN service_invitations i ON i.engagement_id=e.id AND i.accepted_by_id=w.owner_id AND i.accepted_at IS NOT NULL WHERE e.id=engagement_value AND w.id=workspace_value)
$$;
CREATE FUNCTION pp057_workload_actor() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('peppypress.workload_actor',true),'') $$;
CREATE FUNCTION pp057_workload_lead(engagement_value text,actor_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM service_representative_grants g JOIN "user" u ON u.id=g.user_id WHERE g.engagement_id=engagement_value AND g.user_id=actor_value AND g.active=true AND g.revoked_at IS NULL AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN('seller','admin'))
$$;
CREATE FUNCTION pp057_workload_operator(workspace_value text,actor_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=workspace_value AND m.user_id=actor_value AND m.role='operator' AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN('seller','admin'))
$$;
CREATE FUNCTION pp057_retained_fact() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Service work, internal rates and review history are retained; append a new version'; END $$;
CREATE TRIGGER service_effort_revisions_retained BEFORE UPDATE OR DELETE ON service_effort_revisions FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();
CREATE TRIGGER service_internal_rates_retained BEFORE UPDATE OR DELETE ON service_internal_rates FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();
CREATE TRIGGER service_procedure_versions_retained BEFORE UPDATE OR DELETE ON service_procedure_versions FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();
CREATE TRIGGER service_quality_reviews_retained BEFORE UPDATE OR DELETE ON service_quality_reviews FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();
CREATE TRIGGER service_revenue_allocations_retained BEFORE UPDATE OR DELETE ON service_revenue_allocations FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();
CREATE TRIGGER service_workload_events_retained BEFORE UPDATE OR DELETE ON service_workload_events FOR EACH ROW EXECUTE FUNCTION pp057_retained_fact();

CREATE FUNCTION pp057_effort_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain service effort history'; END IF;
 IF NOT pp057_workload_scope(NEW.engagement_id,NEW.workspace_id) OR NEW.operator_id IS DISTINCT FROM pp057_workload_actor() THEN RAISE EXCEPTION 'Effort belongs to its authenticated operator and exact merchant engagement'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.engagement_id,NEW.workspace_id,NEW.task_id,NEW.operator_id,NEW.operator_name,NEW.reference,NEW.reference_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.engagement_id,OLD.workspace_id,OLD.task_id,OLD.operator_id,OLD.operator_name,OLD.reference,OLD.reference_key,OLD.created_at) OR NEW.current_revision<>OLD.current_revision+1 OR NOT EXISTS(SELECT 1 FROM service_effort_revisions r WHERE r.effort_id=NEW.id AND r.number=NEW.current_revision) THEN RAISE EXCEPTION 'An effort correction must append exactly one revision and preserve its work reference'; END IF;
 ELSE
  IF NEW.current_revision<>1 OR NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.task_id AND t.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'Effort requires its exact existing work item'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_effort_guard BEFORE INSERT OR UPDATE OR DELETE ON service_effort FOR EACH ROW EXECUTE FUNCTION pp057_effort_guard();
CREATE FUNCTION pp057_effort_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original service_effort;
BEGIN
 SELECT * INTO original FROM service_effort WHERE id=NEW.effort_id AND engagement_id=NEW.engagement_id AND workspace_id=NEW.workspace_id;
 IF original.id IS NULL OR NEW.actor_id IS DISTINCT FROM pp057_workload_actor() OR original.operator_id<>NEW.actor_id OR NEW.number<>COALESCE((SELECT max(number)+1 FROM service_effort_revisions WHERE effort_id=NEW.effort_id),1) THEN RAISE EXCEPTION 'An authenticated operator appends one exact effort correction'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_effort_revision_guard BEFORE INSERT ON service_effort_revisions FOR EACH ROW EXECUTE FUNCTION pp057_effort_revision_guard();
CREATE FUNCTION pp057_rate_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT pp057_workload_scope(NEW.engagement_id,NEW.workspace_id) OR NEW.created_by_id IS DISTINCT FROM pp057_workload_actor() OR NOT pp057_workload_lead(NEW.engagement_id,NEW.created_by_id) THEN RAISE EXCEPTION 'Only the current service lead records an internal effective rate'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_internal_rate_guard BEFORE INSERT ON service_internal_rates FOR EACH ROW EXECUTE FUNCTION pp057_rate_guard();
CREATE FUNCTION pp057_procedure_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain merchant procedure versions'; END IF;
 IF NOT pp057_workload_scope(NEW.engagement_id,NEW.workspace_id) OR NOT pp057_workload_operator(NEW.workspace_id,pp057_workload_actor()) THEN RAISE EXCEPTION 'Private merchant procedure maintenance needs current workspace operator authority'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.engagement_id,NEW.workspace_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.engagement_id,OLD.workspace_id,OLD.creator_id,OLD.creator_name,OLD.created_at) OR NEW.current_version<>OLD.current_version+1 OR NOT EXISTS(SELECT 1 FROM service_procedure_versions v WHERE v.procedure_id=NEW.id AND v.number=NEW.current_version AND v.title=NEW.title)) THEN RAISE EXCEPTION 'A procedure edit must append a new exact version'; END IF;
 IF TG_OP='INSERT' AND(NEW.current_version<>1 OR NEW.creator_id IS DISTINCT FROM pp057_workload_actor()) THEN RAISE EXCEPTION 'Record the authenticated procedure author'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_procedure_guard BEFORE INSERT OR UPDATE OR DELETE ON service_procedures FOR EACH ROW EXECUTE FUNCTION pp057_procedure_guard();
CREATE FUNCTION pp057_procedure_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.actor_id IS DISTINCT FROM pp057_workload_actor() OR NOT pp057_workload_operator(NEW.workspace_id,NEW.actor_id) OR NEW.number<>COALESCE((SELECT max(number)+1 FROM service_procedure_versions WHERE procedure_id=NEW.procedure_id),1) THEN RAISE EXCEPTION 'A current operator appends one exact procedure version'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_procedure_version_guard BEFORE INSERT ON service_procedure_versions FOR EACH ROW EXECUTE FUNCTION pp057_procedure_version_guard();
CREATE FUNCTION pp057_quality_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT pp057_workload_scope(NEW.engagement_id,NEW.workspace_id) OR NEW.reviewer_id IS DISTINCT FROM pp057_workload_actor() OR NOT pp057_workload_operator(NEW.workspace_id,NEW.reviewer_id) THEN RAISE EXCEPTION 'A quality review needs its current authorised operator and merchant'; END IF;
 IF NEW.procedure_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM service_procedure_versions v WHERE v.id=NEW.procedure_version_id AND v.engagement_id=NEW.engagement_id AND v.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'The quality review must identify the exact merchant procedure version'; END IF;
 IF NEW.follow_up_task_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.follow_up_task_id AND t.workspace_id=NEW.workspace_id AND t.kind='service_quality' AND t.assignee_id=NEW.follow_up_owner_id AND t.due_date=NEW.follow_up_due_date) THEN RAISE EXCEPTION 'Quality follow-up must retain its exact assigned PP004 task'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_quality_guard BEFORE INSERT ON service_quality_reviews FOR EACH ROW EXECUTE FUNCTION pp057_quality_guard();
CREATE FUNCTION pp057_revenue_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terms_value jsonb; fee_value numeric;
BEGIN
 IF NOT pp057_workload_scope(NEW.engagement_id,NEW.workspace_id) OR NEW.actor_id IS DISTINCT FROM pp057_workload_actor() OR NOT pp057_workload_lead(NEW.engagement_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the current service lead allocates agreed revenue for an explicit period'; END IF;
 SELECT p.terms INTO terms_value FROM service_plan_versions p JOIN service_plan_decisions d ON d.engagement_id=p.engagement_id AND d.version=p.version AND d.decision='accepted' WHERE p.engagement_id=NEW.engagement_id AND p.version=NEW.agreement_version AND p.status='accepted';
 fee_value:=(terms_value->>'feeAmount')::numeric * NEW.divisor;
 IF terms_value IS NULL OR terms_value->>'currency' IS DISTINCT FROM NEW.currency OR fee_value IS NULL OR fee_value<>NEW.amount_minor THEN RAISE EXCEPTION 'Allocate only the exact accepted agreement fee and currency'; END IF;
 IF EXISTS(SELECT 1 FROM service_revenue_allocations a WHERE a.engagement_id=NEW.engagement_id AND a.period_start<=NEW.period_end AND a.period_end>=NEW.period_start) THEN RAISE EXCEPTION 'Agreed revenue service periods cannot overlap or count the fee twice'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER service_revenue_guard BEFORE INSERT ON service_revenue_allocations FOR EACH ROW EXECUTE FUNCTION pp057_revenue_guard();

-- PP-057: cover is a bounded delegation, never a workspace membership.
CREATE OR REPLACE FUNCTION pp057_cover_scope_valid(wid text,eid text,tasks jsonb,procedures jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE scope_item text;
BEGIN
  IF jsonb_typeof(tasks)<>'array' OR jsonb_typeof(procedures)<>'array'
    OR jsonb_array_length(tasks)>200 OR jsonb_array_length(procedures)>200
    OR jsonb_array_length(tasks)+jsonb_array_length(procedures)=0 THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(tasks) AS raw(value) WHERE jsonb_typeof(raw.value)<>'string')
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(procedures) AS raw(value) WHERE jsonb_typeof(raw.value)<>'string')
    OR (SELECT count(*) FROM jsonb_array_elements_text(tasks))<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(tasks))
    OR (SELECT count(*) FROM jsonb_array_elements_text(procedures))<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(procedures)) THEN RETURN false; END IF;
  FOR scope_item IN SELECT jsonb_array_elements_text(procedures) LOOP
    IF NOT EXISTS(SELECT 1 FROM service_procedure_versions p WHERE p.id::text=scope_item AND p.workspace_id=wid AND p.engagement_id=eid) THEN RETURN false; END IF;
  END LOOP;
  FOR scope_item IN SELECT jsonb_array_elements_text(tasks) LOOP
    IF NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=scope_item AND t.workspace_id=wid
      AND NOT EXISTS(SELECT 1 FROM approval_requests a WHERE a.task_id=t.id)
      AND (t.kind='checklist' AND NOT EXISTS(SELECT 1 FROM brief_issues b WHERE b.task_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM brand_guide_draft_reviews b WHERE b.task_id=t.id)
        OR t.kind='service_quality' AND EXISTS(SELECT 1 FROM service_quality_reviews q WHERE q.follow_up_task_id=t.id
          AND q.workspace_id=wid AND q.engagement_id=eid AND procedures ? q.procedure_version_id::text))) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION pp057_cover_lead_current(grant_id uuid,wid text,eid text,at_time timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM workspace_cover_lead_grants g
    JOIN workspaces w ON w.id=g.workspace_id
    JOIN service_engagements e ON e.id=g.engagement_id AND e.workspace_id=w.id AND e.merchant_user_id=w.owner_id
    JOIN service_invitations invitation ON invitation.engagement_id=e.id AND invitation.accepted_at IS NOT NULL AND invitation.accepted_by_id=w.owner_id
    JOIN service_representative_grants r ON r.engagement_id=e.id AND r.user_id=g.user_id AND r.active=true AND r.revoked_at IS NULL
    JOIN "user" u ON u.id=g.user_id AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN ('seller','admin')
    WHERE g.id=grant_id AND g.workspace_id=wid AND g.engagement_id=eid AND g.granted_by_id=w.owner_id AND g.revoked_at IS NULL AND g.expires_at>at_time)
$$;

CREATE OR REPLACE FUNCTION pp057_cover_lead_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text:=current_setting('peppypress.cover_actor',true); at_time timestamptz:=NULLIF(current_setting('peppypress.cover_now',true),'')::timestamptz; owner_id text;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain cover delegation history' USING ERRCODE='23514'; END IF;
  SELECT w.owner_id INTO owner_id FROM workspaces w JOIN service_engagements e ON e.id=NEW.engagement_id AND e.workspace_id=w.id AND e.merchant_user_id=w.owner_id WHERE w.id=NEW.workspace_id;
  IF owner_id IS NULL OR actor IS DISTINCT FROM owner_id OR at_time IS NULL
    OR NOT EXISTS(SELECT 1 FROM "user" u WHERE u.id=actor AND u.role='seller' AND u."emailVerified"=true AND COALESCE(u.banned,false)=false) THEN RAISE EXCEPTION 'Owner cover delegation authority required' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
      OR OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_at IS NULL THEN RAISE EXCEPTION 'Cover delegation is immutable except revocation' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.granted_by_id<>actor OR NEW.expires_at<=at_time OR NEW.revoked_at IS NOT NULL
    OR NOT pp057_cover_scope_valid(NEW.workspace_id,NEW.engagement_id,NEW.task_ids,NEW.procedure_version_ids)
    OR NOT EXISTS(SELECT 1 FROM service_representative_grants r JOIN "user" u ON u.id=r.user_id WHERE r.engagement_id=NEW.engagement_id AND r.user_id=NEW.user_id AND r.active=true AND r.revoked_at IS NULL AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN ('seller','admin') AND u.id<>owner_id)
    THEN RAISE EXCEPTION 'Exact cover lead scope or current representative invalid' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workspace_cover_lead_guard BEFORE INSERT OR UPDATE OR DELETE ON workspace_cover_lead_grants FOR EACH ROW EXECUTE FUNCTION pp057_cover_lead_guard();

CREATE OR REPLACE FUNCTION pp057_cover_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text:=current_setting('peppypress.cover_actor',true); at_time timestamptz:=NULLIF(current_setting('peppypress.cover_now',true),'')::timestamptz; owner_id text; lead workspace_cover_lead_grants;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain cover handover history' USING ERRCODE='23514'; END IF;
  SELECT w.owner_id INTO owner_id FROM workspaces w JOIN service_engagements e ON e.id=NEW.engagement_id AND e.workspace_id=w.id AND e.merchant_user_id=w.owner_id WHERE w.id=NEW.workspace_id;
  IF owner_id IS NULL OR at_time IS NULL OR NOT EXISTS(SELECT 1 FROM "user" u WHERE u.id=actor AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN ('seller','admin')) THEN RAISE EXCEPTION 'Verified cover authority required' USING ERRCODE='23514'; END IF;
  IF NEW.lead_grant_id IS NOT NULL THEN SELECT * INTO lead FROM workspace_cover_lead_grants WHERE id=NEW.lead_grant_id; END IF;
  IF actor<>owner_id AND (NEW.lead_grant_id IS NULL OR lead.user_id IS DISTINCT FROM actor OR NOT pp057_cover_lead_current(NEW.lead_grant_id,NEW.workspace_id,NEW.engagement_id,at_time)) THEN RAISE EXCEPTION 'Current owner-delegated representative required' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
      OR OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_at IS NULL THEN RAISE EXCEPTION 'Cover is immutable except revocation' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.creator_id<>actor OR NEW.starts_at>=NEW.ends_at OR NEW.ends_at<=at_time OR NEW.revoked_at IS NOT NULL
    OR NOT pp057_cover_scope_valid(NEW.workspace_id,NEW.engagement_id,NEW.task_ids,NEW.procedure_version_ids)
    OR NOT EXISTS(SELECT 1 FROM "user" u WHERE u.id=NEW.operator_id AND u."emailVerified"=true AND COALESCE(u.banned,false)=false AND u.role IN ('seller','admin') AND u.id<>owner_id)
    OR EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.operator_id AND m.role='reviewer')
    OR NEW.lead_grant_id IS NOT NULL AND (lead.workspace_id<>NEW.workspace_id OR lead.engagement_id<>NEW.engagement_id
      OR NOT pp057_cover_lead_current(NEW.lead_grant_id,NEW.workspace_id,NEW.engagement_id,at_time) OR lead.expires_at<NEW.ends_at
      OR NOT NEW.task_ids<@lead.task_ids OR NOT NEW.procedure_version_ids<@lead.procedure_version_ids)
    THEN RAISE EXCEPTION 'Exact recipient, selected work or timed cover bounds invalid' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workspace_cover_guard BEFORE INSERT OR UPDATE OR DELETE ON workspace_covers FOR EACH ROW EXECUTE FUNCTION pp057_cover_guard();

CREATE OR REPLACE FUNCTION pp057_cover_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Cover events are append-only' USING ERRCODE='23514'; END IF;
  IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.cover_actor',true)
    OR NEW.workspace_id IS DISTINCT FROM current_setting('peppypress.cover_workspace',true)
    OR NEW.outcome<>'confirmed'
    OR NEW.cover_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_covers c WHERE c.id=NEW.cover_id AND c.workspace_id=NEW.workspace_id AND c.engagement_id=NEW.engagement_id)
    OR NEW.lead_grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_cover_lead_grants g WHERE g.id=NEW.lead_grant_id AND g.workspace_id=NEW.workspace_id AND g.engagement_id=NEW.engagement_id)
    THEN RAISE EXCEPTION 'Cover audit subject or actor invalid' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER workspace_cover_event_guard BEFORE INSERT OR UPDATE OR DELETE ON workspace_cover_events FOR EACH ROW EXECUTE FUNCTION pp057_cover_event_guard();


-- Emission-only audit authority for a delegated representative who has no
-- workspace membership. This never changes history/read/retention authority.
CREATE OR REPLACE FUNCTION pp057_cover_audit_source(wid text,aid text,act text,stype text,sid text,ver text,result text,rkey uuid,at_time timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT stype='workspace_cover' AND act IN ('cover_created','cover_revoked') AND result='confirmed' AND EXISTS(
    SELECT 1 FROM workspace_cover_events e JOIN workspace_covers c ON c.id=e.cover_id AND c.workspace_id=e.workspace_id AND c.engagement_id=e.engagement_id
    JOIN workspace_cover_lead_grants g ON g.id=c.lead_grant_id AND g.user_id=aid
    WHERE e.workspace_id=wid AND e.actor_id=aid AND e.action=act AND e.fingerprint=ver AND e.outcome=result
      AND e.request_key=rkey AND e.created_at=at_time AND c.id::text=sid
      AND pp057_cover_lead_current(g.id,wid,c.engagement_id,at_time)
      AND (act='cover_created' AND c.creator_id=aid AND c.created_at=at_time OR act='cover_revoked' AND c.revoked_at=at_time))
$$;
CREATE OR REPLACE FUNCTION pp_governance_audit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Activity facts are append-only'; END IF;
  IF NOT (pp_governance_member(NEW.workspace_id) OR pp057_cover_audit_source(NEW.workspace_id,NEW.actor_id,NEW.action,NEW.subject_type,NEW.subject_id,NEW.version,NEW.outcome,NEW.request_key,NEW.created_at))
    OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.governance_actor',true)
    OR NEW.workspace_id IS DISTINCT FROM current_setting('peppypress.governance_workspace',true)
    OR NEW.actor_name IS DISTINCT FROM (SELECT name FROM "user" WHERE id=NEW.actor_id)
    OR NEW.created_at IS DISTINCT FROM current_setting('peppypress.governance_now',true)::timestamptz
    THEN RAISE EXCEPTION 'A current authenticated workspace actor or exact delegated cover event is required'; END IF;
  RETURN NEW;
END $$;
