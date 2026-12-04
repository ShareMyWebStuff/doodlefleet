-- CreateTable
CREATE TABLE "paid_campaigns" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "active_revision_id" UUID,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "source" JSONB,
    "agreement" JSONB,
    "fingerprint" VARCHAR(64) NOT NULL,
    "approval_request_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_launches" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_launches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_spend" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "series_reference" VARCHAR(500) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "period_start_at" TIMESTAMPTZ(6) NOT NULL,
    "period_end_at" TIMESTAMPTZ(6) NOT NULL,
    "reported_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_spend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_attributions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "order_id" TEXT,
    "line_id" UUID,
    "receipt_reference" VARCHAR(500) NOT NULL,
    "touch_at" TIMESTAMPTZ(6) NOT NULL,
    "reported_at" TIMESTAMPTZ(6) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_pauses" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "paused_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_pauses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_breaches" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "occurrence" INTEGER NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "task_id" TEXT NOT NULL,
    "assignee_id" TEXT NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "last_observed_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" JSONB NOT NULL,

    CONSTRAINT "paid_campaign_breaches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_campaign_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID,
    "action" VARCHAR(40) NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_campaign_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paid_campaigns_workspace_idx" ON "paid_campaigns"("workspace_id", "shop_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaigns_active_revision_scope_key" ON "paid_campaigns"("active_revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaigns_scope_key" ON "paid_campaigns"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_revisions_approval_request_id_key" ON "paid_campaign_revisions"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_revisions_approval_scope_key" ON "paid_campaign_revisions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_revisions_scope_key" ON "paid_campaign_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_revisions_number_key" ON "paid_campaign_revisions"("campaign_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_launches_reference_key" ON "paid_campaign_launches"("campaign_id", "source", "reference");

-- CreateIndex
CREATE INDEX "paid_campaign_spend_reporting_idx" ON "paid_campaign_spend"("campaign_id", "reported_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_spend_reference_key" ON "paid_campaign_spend"("campaign_id", "source", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_attributions_reference_key" ON "paid_campaign_attributions"("campaign_id", "source", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_pauses_reference_key" ON "paid_campaign_pauses"("campaign_id", "source", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_grants_user_key" ON "paid_campaign_grants"("campaign_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_breaches_task_id_key" ON "paid_campaign_breaches"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_breaches_occurrence_key" ON "paid_campaign_breaches"("campaign_id", "kind", "occurrence");

-- CreateIndex
CREATE UNIQUE INDEX "paid_campaign_events_request_key" ON "paid_campaign_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "paid_campaigns" ADD CONSTRAINT "paid_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaigns" ADD CONSTRAINT "paid_campaigns_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaigns" ADD CONSTRAINT "paid_campaigns_active_revision_id_workspace_id_fkey" FOREIGN KEY ("active_revision_id", "workspace_id") REFERENCES "paid_campaign_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_revisions" ADD CONSTRAINT "paid_campaign_revisions_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_revisions" ADD CONSTRAINT "paid_campaign_revisions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_launches" ADD CONSTRAINT "paid_campaign_launches_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_launches" ADD CONSTRAINT "paid_campaign_launches_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "paid_campaign_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_spend" ADD CONSTRAINT "paid_campaign_spend_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_attributions" ADD CONSTRAINT "paid_campaign_attributions_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_pauses" ADD CONSTRAINT "paid_campaign_pauses_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_grants" ADD CONSTRAINT "paid_campaign_grants_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_breaches" ADD CONSTRAINT "paid_campaign_breaches_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paid_campaign_events" ADD CONSTRAINT "paid_campaign_events_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "paid_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass;
 EXECUTE 'ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check';
 EXECUTE 'ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (subject_kind=''paid_campaign'' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND jsonb_typeof(subject_snapshot)=''object'' AND jsonb_typeof(subject_snapshot->''paidCampaignContext'')=''object''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_source_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (kind=''paid_review'' AND checklist_source_id=''16.03''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_related_record_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR kind=''paid_review'')';
END $$;
ALTER TABLE paid_campaigns ADD CONSTRAINT paid_campaigns_revision_values CHECK(current_revision>0);
ALTER TABLE paid_campaign_revisions ADD CONSTRAINT paid_campaign_revisions_values CHECK(number>0 AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(content)='object');
ALTER TABLE paid_campaign_spend ADD CONSTRAINT paid_campaign_spend_values CHECK(kind IN('incremental','cumulative') AND amount_minor>=0 AND currency IN('GBP','EUR','USD','CAD','AUD') AND period_end_at>=period_start_at AND reported_at>=period_end_at);
ALTER TABLE paid_campaign_attributions ADD CONSTRAINT paid_campaign_attribution_values CHECK(reported_at>=touch_at AND(order_id IS NOT NULL OR line_id IS NULL));
ALTER TABLE paid_campaign_grants ADD CONSTRAINT paid_campaign_grants_values CHECK(expires_at>created_at);
ALTER TABLE paid_campaign_breaches ADD CONSTRAINT paid_campaign_breach_values CHECK(kind IN('cap','performance') AND status IN('open','resolved') AND occurrence>0 AND(status<>'resolved' OR resolved_at IS NOT NULL));
CREATE UNIQUE INDEX paid_campaign_breaches_open_key ON paid_campaign_breaches(campaign_id,kind) WHERE status='open';
CREATE FUNCTION pp055_retained_fact() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Paid campaign evidence and actor history are retained and immutable'; END $$;
CREATE TRIGGER paid_campaign_launches_retained BEFORE UPDATE OR DELETE ON paid_campaign_launches FOR EACH ROW EXECUTE FUNCTION pp055_retained_fact();
CREATE TRIGGER paid_campaign_spend_retained BEFORE UPDATE OR DELETE ON paid_campaign_spend FOR EACH ROW EXECUTE FUNCTION pp055_retained_fact();
CREATE TRIGGER paid_campaign_attributions_retained BEFORE UPDATE OR DELETE ON paid_campaign_attributions FOR EACH ROW EXECUTE FUNCTION pp055_retained_fact();
CREATE TRIGGER paid_campaign_pauses_retained BEFORE UPDATE OR DELETE ON paid_campaign_pauses FOR EACH ROW EXECUTE FUNCTION pp055_retained_fact();
CREATE TRIGGER paid_campaign_events_retained BEFORE UPDATE OR DELETE ON paid_campaign_events FOR EACH ROW EXECUTE FUNCTION pp055_retained_fact();
CREATE FUNCTION pp055_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Paid plan versions are retained'; END IF;
 IF(NEW.id,NEW.workspace_id,NEW.campaign_id,NEW.number,NEW.content,NEW.source,NEW.agreement,NEW.fingerprint,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.campaign_id,OLD.number,OLD.content,OLD.source,OLD.agreement,OLD.fingerprint,OLD.actor_id,OLD.actor_name,OLD.created_at) OR(OLD.approval_request_id IS NOT NULL AND NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN RAISE EXCEPTION 'Save a new immutable paid-plan revision and a fresh exact decision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER paid_campaign_revisions_guard BEFORE UPDATE OR DELETE ON paid_campaign_revisions FOR EACH ROW EXECUTE FUNCTION pp055_revision_guard();
CREATE FUNCTION pp055_campaign_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r paid_campaign_revisions; old_r paid_campaign_revisions; a approval_requests;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Paid campaign approval and actual evidence remain readable'; END IF;
 IF TG_OP='UPDATE' AND(NEW.id,NEW.workspace_id,NEW.shop_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.shop_id,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'A paid test cannot move between shops or merchants'; END IF;
 IF NEW.active_revision_id IS NOT NULL THEN
  SELECT * INTO r FROM paid_campaign_revisions WHERE id=NEW.active_revision_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO a FROM approval_requests WHERE id=r.approval_request_id AND workspace_id=NEW.workspace_id;
  IF r.id IS NULL OR a.id IS NULL OR r.campaign_id<>NEW.id OR a.status<>'approved' OR a.subject_kind<>'paid_campaign' OR a.subject_snapshot->>'fingerprint' IS DISTINCT FROM r.fingerprint THEN RAISE EXCEPTION 'Only an exact approved plan can become the effective campaign cap'; END IF;
  IF TG_OP='UPDATE' AND NEW.active_revision_id IS DISTINCT FROM OLD.active_revision_id THEN
   SELECT * INTO old_r FROM paid_campaign_revisions WHERE id=OLD.active_revision_id;
   IF r.number<>NEW.current_revision OR(old_r.id IS NOT NULL AND r.number<=old_r.number) THEN RAISE EXCEPTION 'A replacement cap needs a later exact approved revision'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER paid_campaigns_guard BEFORE INSERT OR UPDATE OR DELETE ON paid_campaigns FOR EACH ROW EXECUTE FUNCTION pp055_campaign_guard();
CREATE FUNCTION pp055_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r paid_campaign_revisions; c paid_campaigns; owner_value text;
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.subject_kind='paid_campaign' THEN RAISE EXCEPTION 'Paid plan decision evidence is retained'; END IF; RETURN OLD; END IF;
 IF NEW.subject_kind<>'paid_campaign' THEN RETURN NEW; END IF;
 SELECT * INTO r FROM paid_campaign_revisions WHERE id::text=NEW.subject_snapshot->'paidCampaignContext'->>'revisionId' AND workspace_id=NEW.workspace_id;
 SELECT * INTO c FROM paid_campaigns WHERE id=r.campaign_id AND workspace_id=r.workspace_id;
 SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR c.id IS NULL OR NEW.title_version<>r.number OR NEW.subject_snapshot->>'fingerprint' IS DISTINCT FROM r.fingerprint OR NEW.subject_snapshot->'content' IS DISTINCT FROM r.content OR NEW.subject_snapshot->'source' IS DISTINCT FROM COALESCE(r.source,'null'::jsonb) OR NEW.subject_snapshot->'agreement' IS DISTINCT FROM COALESCE(r.agreement,'null'::jsonb) OR NEW.subject_snapshot->'paidCampaignContext'->>'campaignId' IS DISTINCT FROM c.id::text THEN RAISE EXCEPTION 'The paid decision pins its exact plan, cap, creative, listing and agreement context'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'pending' OR r.number<>c.current_revision OR NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.requester_id,false) THEN RAISE EXCEPTION 'Request a paid-plan decision with current workspace authority'; END IF;
 ELSE
  IF(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) OR OLD.status<>'pending' THEN RAISE EXCEPTION 'A paid-plan snapshot and terminal decision are immutable'; END IF;
  IF NEW.status IN('approved','changes_requested') AND(r.number<>c.current_revision OR NEW.decision_actor_id IS DISTINCT FROM NEW.approver_id OR NOT(pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.decision_actor_id,true) OR EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.decision_actor_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin') AND NEW.authorized_by_id=owner_value AND NEW.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'Only the current named merchant approver can decide this exact test'; END IF;
 END IF;
 IF NEW.subject_snapshot->>'standingException'='true' AND(NEW.approver_id<>owner_value OR NEW.status='approved' AND(NEW.decision_actor_id<>owner_value OR length(btrim(COALESCE(NEW.decision_reason,'')))=0)) THEN RAISE EXCEPTION 'An exception to the standing agreement requires the merchant owner and a recorded reason'; END IF;
 IF NEW.approver_id<>owner_value AND(NEW.authorized_by_id IS DISTINCT FROM owner_value OR NEW.authorized_at IS NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.approver_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin'))) THEN RAISE EXCEPTION 'A named Reviewer needs explicit owner authority for this exact paid-plan decision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp055_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp055_approval_guard();
CREATE FUNCTION pp055_attribution_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c paid_campaigns;
BEGIN
 SELECT * INTO c FROM paid_campaigns WHERE id=NEW.campaign_id AND workspace_id=NEW.workspace_id;
 IF NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=c.shop_id) THEN RAISE EXCEPTION 'Attribution belongs to this exact merchant shop order'; END IF;
 IF NEW.line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=NEW.line_id AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id AND r.shop_id=c.shop_id) THEN RAISE EXCEPTION 'Attribution line belongs to the selected exact merchant order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp055_attribution_scope_guard BEFORE INSERT ON paid_campaign_attributions FOR EACH ROW EXECUTE FUNCTION pp055_attribution_scope_guard();
CREATE FUNCTION pp055_breach_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Paid campaign breach history is retained'; END IF;
 IF NOT EXISTS(SELECT 1 FROM workspace_tasks WHERE id=NEW.task_id AND workspace_id=NEW.workspace_id AND kind='paid_review') THEN RAISE EXCEPTION 'A paid campaign occurrence links its exact workspace review task'; END IF;
 IF TG_OP='UPDATE' AND((NEW.id,NEW.workspace_id,NEW.campaign_id,NEW.kind,NEW.occurrence,NEW.task_id,NEW.opened_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.campaign_id,OLD.kind,OLD.occurrence,OLD.task_id,OLD.opened_at) OR OLD.status='resolved' AND NEW IS DISTINCT FROM OLD OR NEW.last_observed_at<OLD.last_observed_at) THEN RAISE EXCEPTION 'Preserve resolved breach occurrences; a genuinely new breach gets a new occurrence'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp055_breach_guard BEFORE INSERT OR UPDATE OR DELETE ON paid_campaign_breaches FOR EACH ROW EXECUTE FUNCTION pp055_breach_guard();
