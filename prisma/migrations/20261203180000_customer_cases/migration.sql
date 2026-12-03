BEGIN;
-- CreateTable
CREATE TABLE "customer_case_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" TEXT,
    "revoked_by_name" TEXT,
    "revoke_reason" VARCHAR(2000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_case_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_cases" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "enquiry" VARCHAR(10000) NOT NULL,
    "order_id" TEXT,
    "line_id" UUID,
    "parcel_id" UUID,
    "source_snapshot" JSONB NOT NULL,
    "assignee_id" TEXT,
    "assignee_name" TEXT,
    "response_deadline" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'open',
    "next_action" VARCHAR(2000) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "task_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_case_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "case_id" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID,
    "fingerprint" VARCHAR(64),
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_case_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_case_replies" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "case_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(12) NOT NULL DEFAULT 'draft',
    "body" VARCHAR(10000) NOT NULL,
    "channel" VARCHAR(24),
    "sent_at" TIMESTAMPTZ(6),
    "sent_reference" VARCHAR(2000),
    "sender_id" TEXT,
    "sender_name" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_case_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_case_evidence" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "case_id" UUID NOT NULL,
    "request_key" UUID NOT NULL,
    "filename" VARCHAR(240) NOT NULL,
    "content_type" VARCHAR(80) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "input_sha256" VARCHAR(64) NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "uploader_name" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'processing',
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "failure_reason" VARCHAR(80),
    "width" INTEGER,
    "height" INTEGER,
    "sha256" VARCHAR(64),
    "has_alpha" BOOLEAN,
    "orientation" INTEGER,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_case_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_replacements" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "case_id" UUID NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_replacements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_replacement_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "replacement_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "approval_request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_replacement_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_case_grants_access_idx" ON "customer_case_grants"("workspace_id", "shop_id", "user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_grants_scope_key" ON "customer_case_grants"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_grants_request_key" ON "customer_case_grants"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_cases_task_id_key" ON "customer_cases"("task_id");

-- CreateIndex
CREATE INDEX "customer_cases_queue_idx" ON "customer_cases"("workspace_id", "shop_id", "status", "response_deadline");

-- CreateIndex
CREATE UNIQUE INDEX "customer_cases_scope_key" ON "customer_cases"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_cases_task_scope_key" ON "customer_cases"("task_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_cases_request_key" ON "customer_cases"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_events_sequence_key" ON "customer_case_events"("sequence");

-- CreateIndex
CREATE INDEX "customer_case_events_history_idx" ON "customer_case_events"("case_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_events_request_key" ON "customer_case_events"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_replies_scope_key" ON "customer_case_replies"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_replies_request_key" ON "customer_case_replies"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_evidence_object_key_key" ON "customer_case_evidence"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_evidence_scope_key" ON "customer_case_evidence"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_case_evidence_request_key" ON "customer_case_evidence"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacements_case_id_key" ON "customer_replacements"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacements_scope_key" ON "customer_replacements"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacements_case_scope_key" ON "customer_replacements"("case_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacement_revisions_approval_request_id_key" ON "customer_replacement_revisions"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacement_revisions_scope_key" ON "customer_replacement_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacement_revisions_number_key" ON "customer_replacement_revisions"("replacement_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacement_revisions_approval_scope_key" ON "customer_replacement_revisions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_replacement_revisions_request_key" ON "customer_replacement_revisions"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_parcel_id_workspace_id_fkey" FOREIGN KEY ("parcel_id", "workspace_id") REFERENCES "supplier_parcels"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_case_events" ADD CONSTRAINT "customer_case_events_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_case_replies" ADD CONSTRAINT "customer_case_replies_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_case_evidence" ADD CONSTRAINT "customer_case_evidence_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_replacements" ADD CONSTRAINT "customer_replacements_case_id_workspace_id_fkey" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "customer_cases"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_replacement_revisions" ADD CONSTRAINT "customer_replacement_revisions_replacement_id_workspace_id_fkey" FOREIGN KEY ("replacement_id", "workspace_id") REFERENCES "customer_replacements"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "customer_replacement_revisions" ADD CONSTRAINT "customer_replacement_revisions_approval_request_id_workspa_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX customer_case_grants_current_key ON customer_case_grants(workspace_id,shop_id,user_id) WHERE revoked_at IS NULL;
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK((kind='checklist' AND checklist_source_id IN('01.07','04.08','16.03')) OR(kind='approval' AND checklist_source_id='PP005') OR(kind='launch_checklist' AND checklist_source_id='PP030') OR(kind='order_hold' AND checklist_source_id='PP032') OR(kind='customer_case' AND checklist_source_id='PP036'));
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK(kind IN('approval','order_hold','customer_case') OR listing_id IS NOT NULL);
-- Extend the current polymorphic check without changing any earlier subject.
DO $$DECLARE prior text;BEGIN SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass;EXECUTE 'ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check';EXECUTE 'ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (subject_kind=''customer_replacement'' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND jsonb_typeof(subject_snapshot)=''object''))';END $$;
CREATE FUNCTION pp_customer_case_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$SELECT COALESCE(NULLIF(current_setting('peppypress.customer_case_now',true),''),CURRENT_TIMESTAMP::text)::timestamptz$$;
CREATE FUNCTION pp_customer_case_actor(wid text,shop text,actor text DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(current_setting('peppypress.customer_case_workspace',true)=wid AND (actor IS NULL OR actor=current_setting('peppypress.customer_case_actor',true)) AND EXISTS(SELECT 1 FROM shops s JOIN workspaces w ON w.id=s.workspace_id JOIN "user" owner ON owner.id=w.owner_id JOIN "user" person ON person.id=current_setting('peppypress.customer_case_actor',true) LEFT JOIN workspace_memberships member ON member.workspace_id=wid AND member.user_id=person.id WHERE s.id=shop AND s.workspace_id=wid AND owner."emailVerified" AND NOT owner.banned AND owner.role IN('seller','admin') AND person."emailVerified" AND NOT person.banned AND person.role IN('seller','admin') AND (person.id=w.owner_id OR member.role='operator' AND EXISTS(SELECT 1 FROM customer_case_grants g WHERE g.workspace_id=wid AND g.shop_id=shop AND g.user_id=person.id AND g.revoked_at IS NULL AND g.expires_at>pp_customer_case_time()))),false)
$$;
CREATE FUNCTION pp_customer_case_reviewer(wid text,case_value uuid,revision_value uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM customer_replacement_revisions r JOIN customer_replacements proposal ON proposal.id=r.replacement_id AND proposal.workspace_id=r.workspace_id JOIN customer_cases c ON c.id=proposal.case_id AND c.workspace_id=proposal.workspace_id JOIN approval_requests a ON a.id=r.approval_request_id AND a.workspace_id=r.workspace_id JOIN workspaces w ON w.id=c.workspace_id JOIN "user" owner ON owner.id=w.owner_id JOIN "user" actor ON actor.id=current_setting('peppypress.customer_case_actor',true) JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE r.id=revision_value AND c.id=case_value AND c.workspace_id=wid AND current_setting('peppypress.customer_case_workspace',true)=wid AND actor.id=a.approver_id AND m.role='reviewer' AND actor."emailVerified" AND NOT actor.banned AND actor.role IN('seller','admin') AND owner."emailVerified" AND NOT owner.banned AND a.authorized_by_id=w.owner_id AND a.authorized_at IS NOT NULL)
$$;
CREATE FUNCTION pp_customer_case_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Case grant history is retained'; END IF;
 IF NOT COALESCE(pp_etsy_import_owner(NEW.workspace_id,current_setting('peppypress.customer_case_actor',true)),false) OR current_setting('peppypress.customer_case_workspace',true) IS DISTINCT FROM NEW.workspace_id OR NOT EXISTS(SELECT 1 FROM shops WHERE id=NEW.shop_id AND workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'Only the owner authorises shop customer case access'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by_id IS DISTINCT FROM current_setting('peppypress.customer_case_actor',true) OR NEW.expires_at<=pp_customer_case_time() OR NEW.expires_at>pp_customer_case_time()+interval '366 days' OR NEW.revoked_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.user_id AND m.role='operator' AND u."emailVerified" AND NOT u.banned AND u.role IN('seller','admin')) THEN RAISE EXCEPTION 'Explicit verified Operator case grant required'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by_id','revoked_by_name','revoke_reason'])<>(to_jsonb(OLD)-ARRAY['revoked_at','revoked_by_id','revoked_by_name','revoke_reason']) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id IS DISTINCT FROM current_setting('peppypress.customer_case_actor',true) THEN RAISE EXCEPTION 'Case grant issuance is immutable'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER customer_case_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_case_grants FOR EACH ROW EXECUTE FUNCTION pp_customer_case_grant_guard();

CREATE FUNCTION pp_customer_case_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Customer case history is retained'; END IF;
 IF NOT pp_customer_case_actor(NEW.workspace_id,NEW.shop_id) OR NEW.kind NOT IN('presale','delivery','quality') OR NEW.status NOT IN('open','in_progress','waiting_on_buyer','blocked','resolved') OR length(btrim(NEW.next_action))=0 OR length(btrim(NEW.enquiry))=0 OR NEW.revision<1 OR (NEW.status='resolved')<>(NEW.resolved_at IS NOT NULL) THEN RAISE EXCEPTION 'Scoped customer case and response plan required'; END IF;
 IF NEW.kind='presale' AND (NEW.order_id IS NOT NULL OR NEW.line_id IS NOT NULL OR NEW.parcel_id IS NOT NULL) OR NEW.kind<>'presale' AND (NEW.order_id IS NULL OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts r WHERE r.order_id=NEW.order_id AND r.shop_id=NEW.shop_id AND r.workspace_id=NEW.workspace_id)) THEN RAISE EXCEPTION 'Exact original sale required for this case'; END IF;
 IF NEW.line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM etsy_order_transactions line JOIN etsy_order_receipts r ON r.id=line.receipt_id AND r.workspace_id=line.workspace_id WHERE line.id=NEW.line_id AND line.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id AND r.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Case line is outside original sale'; END IF;
 IF NEW.parcel_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_parcels p JOIN supplier_tracking_states s ON s.id=p.state_id AND s.workspace_id=p.workspace_id JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id WHERE p.id=NEW.parcel_id AND p.workspace_id=NEW.workspace_id AND i.order_id=NEW.order_id AND i.shop_id=NEW.shop_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.scope) part WHERE part->>'lineId'=NEW.line_id::text)) THEN RAISE EXCEPTION 'Affected parcel does not contain this case line'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.shop_id,NEW.kind,NEW.title,NEW.enquiry,NEW.order_id,NEW.line_id,NEW.parcel_id,NEW.source_snapshot,NEW.task_id,NEW.creator_id,NEW.creator_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.kind,OLD.title,OLD.enquiry,OLD.order_id,OLD.line_id,OLD.parcel_id,OLD.source_snapshot,OLD.task_id,OLD.creator_id,OLD.creator_name,OLD.request_key,OLD.created_at) OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'Case identity and source are retained; use an explicit current revision'; END IF;
 IF NEW.assignee_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id OR OLD.status='resolved' AND NEW.status<>'resolved') AND NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=NEW.assignee_id LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=u.id WHERE w.id=NEW.workspace_id AND u."emailVerified" AND NOT u.banned AND u.role IN('seller','admin') AND (u.id=w.owner_id OR m.role='operator' AND EXISTS(SELECT 1 FROM customer_case_grants g WHERE g.workspace_id=w.id AND g.shop_id=NEW.shop_id AND g.user_id=u.id AND g.revoked_at IS NULL AND g.expires_at>pp_customer_case_time()))) THEN RAISE EXCEPTION 'Assignment requires current shop case access'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER customer_case_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_cases FOR EACH ROW EXECUTE FUNCTION pp_customer_case_guard();

CREATE FUNCTION pp_customer_case_child_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_cases;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Customer case evidence and history are retained'; END IF;
 SELECT * INTO c FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id;
 IF c.id IS NULL OR NOT pp_customer_case_actor(c.workspace_id,c.shop_id) THEN RAISE EXCEPTION 'Current shop customer case authority required'; END IF;
 IF TG_TABLE_NAME='customer_case_replies' THEN
  IF c.status='resolved' OR NEW.status NOT IN('draft','sent') OR NEW.revision<1 OR length(btrim(NEW.body))=0 THEN RAISE EXCEPTION 'Open case and explicit reply state required'; END IF;
  IF TG_OP='UPDATE' AND (OLD.status='sent' OR (NEW.id,NEW.workspace_id,NEW.case_id,NEW.created_by_id,NEW.created_by_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.case_id,OLD.created_by_id,OLD.created_by_name,OLD.request_key,OLD.created_at) OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'Sent replies are immutable and drafts require current revision'; END IF;
  IF NEW.status='sent' AND (NEW.sent_at IS NULL OR NEW.sent_at>pp_customer_case_time() OR NEW.sender_id IS DISTINCT FROM current_setting('peppypress.customer_case_actor',true) OR NEW.channel NOT IN('etsy_manual','email_manual','other_manual') OR length(btrim(NEW.sent_reference))=0 OR TG_OP='UPDATE' AND NEW.body<>OLD.body) THEN RAISE EXCEPTION 'Explicit manual sent evidence must match exact saved wording'; END IF;
  IF NEW.status='draft' AND (NEW.sent_at IS NOT NULL OR NEW.sender_id IS NOT NULL OR NEW.sent_reference IS NOT NULL OR NEW.channel IS NOT NULL) THEN RAISE EXCEPTION 'Drafts are unsent'; END IF;
 ELSE
  IF c.status='resolved' THEN RAISE EXCEPTION 'Reopen a resolved case before uploading evidence'; END IF;
  IF NEW.status NOT IN('processing','completed','failed') OR NEW.byte_size NOT BETWEEN 1 AND 10485760 OR NEW.content_type NOT IN('image/png','image/jpeg') OR NEW.input_sha256!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Bounded private image evidence required'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.case_id,NEW.filename,NEW.content_type,NEW.byte_size,NEW.input_sha256,NEW.object_key,NEW.uploader_id,NEW.uploader_name,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.case_id,OLD.filename,OLD.content_type,OLD.byte_size,OLD.input_sha256,OLD.object_key,OLD.uploader_id,OLD.uploader_name,OLD.request_key,OLD.created_at) OR OLD.status='completed') THEN RAISE EXCEPTION 'Completed evidence and original upload identity are immutable'; END IF;
  IF NEW.status='completed' AND (NEW.sha256 IS DISTINCT FROM NEW.input_sha256 OR NEW.width IS NULL OR NEW.height IS NULL OR NEW.width::bigint*NEW.height>50000000 OR NEW.completed_at IS NULL) THEN RAISE EXCEPTION 'Completed evidence must retain exact validated bytes'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER customer_case_reply_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_case_replies FOR EACH ROW EXECUTE FUNCTION pp_customer_case_child_guard();
CREATE TRIGGER customer_case_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_case_evidence FOR EACH ROW EXECUTE FUNCTION pp_customer_case_child_guard();

CREATE FUNCTION pp_customer_case_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_cases;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Customer case history is append only'; END IF;
 SELECT * INTO c FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id;
 IF c.id IS NULL OR NEW.actor_id IS DISTINCT FROM current_setting('peppypress.customer_case_actor',true) OR NOT(pp_customer_case_actor(c.workspace_id,c.shop_id) OR NEW.event='replacement_decided' AND pp_customer_case_reviewer(c.workspace_id,c.id,(NEW.data->>'revisionId')::uuid)) THEN RAISE EXCEPTION 'Scoped authenticated case event required'; END IF;
 IF NEW.event NOT IN('created','updated','internal_note','reply_draft_saved','reply_recorded_sent','resolved','reopened','replacement_saved','replacement_review_requested','replacement_approver_authorised','replacement_decided','evidence_added') OR jsonb_typeof(NEW.data)<>'object' THEN RAISE EXCEPTION 'Supported private case event required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER customer_case_event_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_case_events FOR EACH ROW EXECUTE FUNCTION pp_customer_case_event_guard();

CREATE FUNCTION pp_customer_replacement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_cases;proposal customer_replacements;part jsonb;allowed integer;photo text;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Replacement scope and decisions are retained'; END IF;
 IF TG_TABLE_NAME='customer_replacements' THEN
  SELECT * INTO c FROM customer_cases WHERE id=NEW.case_id AND workspace_id=NEW.workspace_id;
  IF c.id IS NULL OR c.status='resolved' OR NOT pp_customer_case_actor(c.workspace_id,c.shop_id) OR TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.case_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.case_id,OLD.created_at) OR NEW.current_revision<>OLD.current_revision+1) THEN RAISE EXCEPTION 'Current open case replacement proposal required'; END IF;
 ELSE
  SELECT * INTO proposal FROM customer_replacements WHERE id=NEW.replacement_id AND workspace_id=NEW.workspace_id;SELECT * INTO c FROM customer_cases WHERE id=proposal.case_id AND workspace_id=proposal.workspace_id;
  IF c.id IS NULL OR NOT pp_customer_case_actor(c.workspace_id,c.shop_id) THEN RAISE EXCEPTION 'Replacement revision belongs to this authorised case'; END IF;
  IF TG_OP='UPDATE' THEN
   IF (to_jsonb(NEW)-'approval_request_id')<>(to_jsonb(OLD)-'approval_request_id') OR OLD.approval_request_id IS NOT NULL OR NEW.approval_request_id IS NULL THEN RAISE EXCEPTION 'Replacement revision snapshots are immutable'; END IF;
  ELSE
   IF c.status='resolved' OR NEW.number<>proposal.current_revision OR jsonb_typeof(NEW.snapshot)<>'object' OR NEW.snapshot->>'caseId'<>c.id::text OR NEW.snapshot->>'replacementId'<>proposal.id::text OR (NEW.snapshot->>'revision')::integer<>NEW.number OR (NEW.snapshot->>'quantity')!~'^[1-9][0-9]*$' THEN RAISE EXCEPTION 'Exact current replacement snapshot required'; END IF;
   IF c.line_id IS NOT NULL AND NEW.snapshot->>'lineId'<>c.line_id::text OR c.parcel_id IS NOT NULL AND NEW.snapshot->>'parcelId'<>c.parcel_id::text THEN RAISE EXCEPTION 'Fixed case target cannot change'; END IF;
   SELECT t.quantity INTO allowed FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id::text=NEW.snapshot->>'lineId' AND t.workspace_id=c.workspace_id AND r.order_id=c.order_id AND r.shop_id=c.shop_id;
   IF NEW.snapshot->>'parcelId' IS NOT NULL THEN SELECT (pitem->>'quantity')::integer INTO allowed FROM supplier_parcels p CROSS JOIN LATERAL jsonb_array_elements(p.scope) pitem JOIN supplier_tracking_states s ON s.id=p.state_id AND s.workspace_id=p.workspace_id JOIN supplier_submission_intents i ON i.id=s.intent_id AND i.workspace_id=s.workspace_id WHERE p.id::text=NEW.snapshot->>'parcelId' AND p.workspace_id=c.workspace_id AND i.order_id=c.order_id AND pitem->>'lineId'=NEW.snapshot->>'lineId';END IF;
   IF allowed IS NULL OR (NEW.snapshot->>'quantity')::integer>allowed THEN RAISE EXCEPTION 'Replacement exceeds exact affected sale or parcel quantity'; END IF;
   FOR photo IN SELECT jsonb_array_elements_text(NEW.snapshot->'evidenceIds') LOOP IF NOT EXISTS(SELECT 1 FROM customer_case_evidence e WHERE e.id::text=photo AND e.case_id=c.id AND e.workspace_id=c.workspace_id AND e.status='completed') THEN RAISE EXCEPTION 'Replacement evidence belongs to this case';END IF;END LOOP;
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER customer_replacement_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_replacements FOR EACH ROW EXECUTE FUNCTION pp_customer_replacement_guard();
CREATE TRIGGER customer_replacement_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON customer_replacement_revisions FOR EACH ROW EXECUTE FUNCTION pp_customer_replacement_guard();

CREATE FUNCTION pp_customer_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_cases;r customer_replacement_revisions;p customer_replacements;owner_id text;actor text:=current_setting('peppypress.customer_case_actor',true);
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.subject_kind='customer_replacement' THEN RAISE EXCEPTION 'Replacement approvals are retained'; END IF;RETURN OLD;END IF;
 IF NEW.subject_kind<>'customer_replacement' THEN RETURN NEW;END IF;
 SELECT * INTO r FROM customer_replacement_revisions WHERE id::text=NEW.subject_snapshot->'customerReplacementContext'->>'revisionId' AND workspace_id=NEW.workspace_id;SELECT * INTO p FROM customer_replacements WHERE id=r.replacement_id AND workspace_id=r.workspace_id;SELECT * INTO c FROM customer_cases WHERE id=p.case_id AND workspace_id=p.workspace_id;SELECT w.owner_id INTO owner_id FROM workspaces w WHERE w.id=NEW.workspace_id;
 IF c.id IS NULL OR NEW.subject_snapshot-ARRAY['customerReplacementContext','snapshotHash'] IS DISTINCT FROM r.snapshot OR NEW.subject_snapshot->>'snapshotHash'<>r.snapshot_hash OR NEW.title_version<>r.number THEN RAISE EXCEPTION 'PP005 replacement approval pins exact immutable revision'; END IF;
 IF TG_OP='INSERT' THEN
  IF c.status='resolved' OR r.number<>p.current_revision OR NOT pp_customer_case_actor(c.workspace_id,c.shop_id,NEW.requester_id) OR NEW.subject_snapshot->>'costMinor' IS NULL OR NEW.subject_snapshot->>'currency' IS NULL OR jsonb_array_length(NEW.subject_snapshot->'evidenceIds')=0 OR NEW.approver_id<>owner_id AND (actor<>owner_id OR NEW.authorized_by_id<>owner_id OR NEW.authorized_at IS NULL) THEN RAISE EXCEPTION 'Complete replacement terms and explicit named merchant authority required';END IF;
 ELSE
  IF (NEW.id,NEW.workspace_id,NEW.subject_kind,NEW.subject_snapshot,NEW.title_version,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.subject_kind,OLD.subject_snapshot,OLD.title_version,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) OR OLD.status<>'pending' THEN RAISE EXCEPTION 'Replacement approval history and terminal decision are immutable';END IF;
  IF NEW.status IN('approved','changes_requested') THEN
   IF c.status='resolved' OR r.number<>p.current_revision OR NEW.approver_id<>actor OR NEW.decision_actor_id<>actor OR NOT(pp_customer_case_actor(c.workspace_id,c.shop_id) AND actor=owner_id OR pp_customer_case_reviewer(c.workspace_id,c.id,r.id)) THEN RAISE EXCEPTION 'Only the current explicitly named approver decides this exact open replacement';END IF;
  ELSIF NEW.approver_id IS DISTINCT FROM OLD.approver_id OR NEW.authorized_at IS DISTINCT FROM OLD.authorized_at THEN IF actor<>owner_id OR NOT pp_customer_case_actor(c.workspace_id,c.shop_id) THEN RAISE EXCEPTION 'Only owner authorises each named Reviewer';END IF;
  ELSIF NOT pp_customer_case_actor(c.workspace_id,c.shop_id) THEN RAISE EXCEPTION 'Replacement supersession requires current case access';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER customer_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_customer_approval_guard();
COMMIT;
