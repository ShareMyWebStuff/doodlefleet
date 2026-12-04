-- CreateTable
CREATE TABLE "social_posting_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" VARCHAR(24) NOT NULL,
    "account" VARCHAR(500) NOT NULL,
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_posting_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_publication_attempts" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entry_id" UUID NOT NULL,
    "entry_revision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "route" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(100),
    "provider_account_id" VARCHAR(500),
    "evidence_origin" VARCHAR(16) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "external_reference" VARCHAR(100) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "initiated_by_id" TEXT NOT NULL,
    "initiated_by_name" TEXT NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "outbound_started_at" TIMESTAMPTZ(6),
    "attempted_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "provider_post_id" VARCHAR(500),
    "public_post_url" VARCHAR(2000),
    "published_at" TIMESTAMPTZ(6),
    "failure_code" VARCHAR(100),
    "next_action" VARCHAR(2000),
    "next_attempt_at" TIMESTAMPTZ(6),
    "lease_token" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_publication_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_post_comments" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "attempt_id" UUID NOT NULL,
    "source" VARCHAR(24) NOT NULL,
    "reference" VARCHAR(2000) NOT NULL,
    "reference_hash" VARCHAR(64) NOT NULL,
    "comment_url" VARCHAR(2000),
    "body" VARCHAR(4000) NOT NULL,
    "task_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "observed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_post_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_post_metrics" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "attempt_id" UUID NOT NULL,
    "source" VARCHAR(500) NOT NULL,
    "reference" VARCHAR(2000) NOT NULL,
    "reference_hash" VARCHAR(64) NOT NULL,
    "clicks" INTEGER,
    "measured_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_post_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_post_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "attempt_id" UUID,
    "action" VARCHAR(50) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_post_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "social_posting_grants_user_idx" ON "social_posting_grants"("workspace_id", "user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "social_posting_grants_account_key" ON "social_posting_grants"("workspace_id", "user_id", "channel", "account");

-- CreateIndex
CREATE UNIQUE INDEX "social_publication_attempts_entry_id_key" ON "social_publication_attempts"("entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_publication_attempts_external_reference_key" ON "social_publication_attempts"("external_reference");

-- CreateIndex
CREATE INDEX "social_publication_attempts_due_idx" ON "social_publication_attempts"("status", "next_attempt_at", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "social_publication_attempts_entry_scope_key" ON "social_publication_attempts"("entry_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_publication_attempts_scope_key" ON "social_publication_attempts"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_comments_task_id_key" ON "social_post_comments"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_comments_task_scope_key" ON "social_post_comments"("task_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_comments_reference_key" ON "social_post_comments"("attempt_id", "source", "reference_hash");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_comments_scope_key" ON "social_post_comments"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_metrics_reference_key" ON "social_post_metrics"("attempt_id", "source", "reference_hash");

-- CreateIndex
CREATE INDEX "social_post_events_attempt_idx" ON "social_post_events"("workspace_id", "attempt_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "social_post_events_request_key" ON "social_post_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "social_posting_grants" ADD CONSTRAINT "social_posting_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_publication_attempts" ADD CONSTRAINT "social_publication_attempts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_publication_attempts" ADD CONSTRAINT "social_publication_attempts_entry_id_workspace_id_fkey" FOREIGN KEY ("entry_id", "workspace_id") REFERENCES "marketing_entries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_publication_attempts" ADD CONSTRAINT "social_publication_attempts_entry_revision_id_workspace_id_fkey" FOREIGN KEY ("entry_revision_id", "workspace_id") REFERENCES "marketing_entry_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_publication_attempts" ADD CONSTRAINT "social_publication_attempts_approval_request_id_workspace__fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_comments" ADD CONSTRAINT "social_post_comments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_comments" ADD CONSTRAINT "social_post_comments_attempt_id_workspace_id_fkey" FOREIGN KEY ("attempt_id", "workspace_id") REFERENCES "social_publication_attempts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_comments" ADD CONSTRAINT "social_post_comments_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_metrics" ADD CONSTRAINT "social_post_metrics_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_metrics" ADD CONSTRAINT "social_post_metrics_attempt_id_workspace_id_fkey" FOREIGN KEY ("attempt_id", "workspace_id") REFERENCES "social_publication_attempts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "social_post_events" ADD CONSTRAINT "social_post_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Preserve existing task kinds while adding response work with no artificial draft.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_source_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (kind=''social_comment'' AND checklist_source_id=''16.03''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_related_record_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR kind=''social_comment'')';
END $$;
ALTER TABLE social_posting_grants ADD CONSTRAINT social_posting_grants_values CHECK(channel IN('pinterest','instagram','facebook') AND length(account)>0 AND expires_at>created_at);
ALTER TABLE social_publication_attempts ADD CONSTRAINT social_publication_attempts_values CHECK(route IN('manual','integration') AND evidence_origin IN('manual','fixture','live') AND status IN('queued','running','awaiting_confirmation','published','failed','needs_reconciliation','paused') AND revision>0 AND attempts>=0 AND generation>0 AND ((lease_token IS NULL)=(lease_expires_at IS NULL)) AND (route<>'manual' OR (provider_key IS NULL AND provider_account_id IS NULL AND evidence_origin='manual')) AND (route<>'integration' OR (provider_key IS NOT NULL AND evidence_origin IN('fixture','live') AND (outbound_started_at IS NULL OR provider_account_id IS NOT NULL))) AND (status<>'published' OR (published_at IS NOT NULL AND public_post_url IS NOT NULL AND confirmed_at IS NOT NULL)));
ALTER TABLE social_post_metrics ADD CONSTRAINT social_post_metrics_clicks CHECK(clicks IS NULL OR clicks>=0);
ALTER TABLE social_post_events ADD CONSTRAINT social_post_events_outcome CHECK(outcome IN('requested','confirmed','failed','unknown','held'));
CREATE FUNCTION pp052_retained_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Social publication evidence is retained and immutable'; END $$;
CREATE TRIGGER social_post_metrics_retained BEFORE UPDATE OR DELETE ON social_post_metrics FOR EACH ROW EXECUTE FUNCTION pp052_retained_row();
CREATE TRIGGER social_post_events_retained BEFORE UPDATE OR DELETE ON social_post_events FOR EACH ROW EXECUTE FUNCTION pp052_retained_row();
CREATE FUNCTION pp052_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r marketing_entry_revisions; e marketing_entries; a approval_requests; owner_value text;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Publication intents and confirmed outcomes are retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.entry_id,NEW.entry_revision_id,NEW.revision,NEW.approval_request_id,NEW.route,NEW.provider_key,NEW.evidence_origin,NEW.external_reference,NEW.snapshot,NEW.initiated_by_id,NEW.initiated_by_name,NEW.scheduled_at,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.entry_id,OLD.entry_revision_id,OLD.revision,OLD.approval_request_id,OLD.route,OLD.provider_key,OLD.evidence_origin,OLD.external_reference,OLD.snapshot,OLD.initiated_by_id,OLD.initiated_by_name,OLD.scheduled_at,OLD.created_at) THEN RAISE EXCEPTION 'An attempt keeps its exact revision, route, account and external reference'; END IF;
  IF (OLD.provider_account_id IS NOT NULL AND NEW.provider_account_id IS DISTINCT FROM OLD.provider_account_id) OR (OLD.provider_account_id IS NULL AND NEW.provider_account_id IS NOT NULL AND (length(NEW.provider_account_id)=0 OR OLD.outbound_started_at IS NOT NULL OR NEW.outbound_started_at IS NOT NULL)) THEN RAISE EXCEPTION 'Bind the authorised provider account once before the outbound fence'; END IF;
  IF OLD.outbound_started_at IS NOT NULL AND NEW.outbound_started_at IS DISTINCT FROM OLD.outbound_started_at THEN RAISE EXCEPTION 'An outbound fence cannot be removed or reset'; END IF;
  IF OLD.status='published' AND (NEW.status,NEW.public_post_url,NEW.provider_post_id,NEW.published_at,NEW.confirmed_at) IS DISTINCT FROM (OLD.status,OLD.public_post_url,OLD.provider_post_id,OLD.published_at,OLD.confirmed_at) THEN RAISE EXCEPTION 'The confirmed original post is immutable'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO r FROM marketing_entry_revisions WHERE id=NEW.entry_revision_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO e FROM marketing_entries WHERE id=NEW.entry_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO a FROM approval_requests WHERE id=NEW.approval_request_id AND workspace_id=NEW.workspace_id;
 SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR e.id IS NULL OR a.id IS NULL OR r.entry_id<>e.id OR r.number<>NEW.revision OR e.current_revision<>r.number OR r.approval_request_id IS DISTINCT FROM a.id OR a.status<>'approved' OR a.subject_kind<>'campaign_entry' OR r.ready_at IS NULL OR r.planned_at IS DISTINCT FROM NEW.scheduled_at OR r.content->>'kind'<>'organic_post' THEN RAISE EXCEPTION 'Publish one exact approved and ready organic entry'; END IF;
 IF NEW.snapshot->>'entryId' IS DISTINCT FROM e.id::text OR NEW.snapshot->>'entryRevisionId' IS DISTINCT FROM r.id::text OR NEW.snapshot->>'approvalId' IS DISTINCT FROM a.id OR NEW.snapshot->>'entryFingerprint' IS DISTINCT FROM r.fingerprint OR NEW.snapshot->'content' IS DISTINCT FROM r.content OR NEW.snapshot->'creative' IS DISTINCT FROM r.creative OR NEW.snapshot->>'copy' IS DISTINCT FROM r.content->>'copy' OR NEW.snapshot->>'altText' IS DISTINCT FROM r.content->>'altText' OR NEW.snapshot->>'channel' IS DISTINCT FROM r.content->>'channel' OR NEW.snapshot->>'account' IS DISTINCT FROM r.content->>'account' OR NEW.snapshot->'destination' IS DISTINCT FROM a.subject_snapshot->'destination' THEN RAISE EXCEPTION 'Publication snapshot keeps the exact approved creative, wording and destination'; END IF;
 IF NOT (pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.initiated_by_id,true) OR (pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.initiated_by_id,false) AND EXISTS(SELECT 1 FROM social_posting_grants g WHERE g.workspace_id=NEW.workspace_id AND g.user_id=NEW.initiated_by_id AND g.channel=NEW.snapshot->>'channel' AND g.account=NEW.snapshot->>'account' AND g.granted_by_id=owner_value AND g.revoked_at IS NULL AND g.expires_at>NEW.created_at))) THEN RAISE EXCEPTION 'The initiating Operator needs current exact-account posting authority'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER social_publication_guard BEFORE INSERT OR UPDATE OR DELETE ON social_publication_attempts FOR EACH ROW EXECUTE FUNCTION pp052_publication_guard();
CREATE FUNCTION pp052_comment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Comment evidence and response history are retained'; END IF;
 IF (NEW.id,NEW.workspace_id,NEW.attempt_id,NEW.source,NEW.reference,NEW.reference_hash,NEW.comment_url,NEW.body,NEW.actor_id,NEW.actor_name,NEW.observed_at,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.attempt_id,OLD.source,OLD.reference,OLD.reference_hash,OLD.comment_url,OLD.body,OLD.actor_id,OLD.actor_name,OLD.observed_at,OLD.created_at) OR (OLD.task_id IS NOT NULL AND NEW.task_id IS DISTINCT FROM OLD.task_id) THEN RAISE EXCEPTION 'A comment retains its original evidence and one response task'; END IF;
 IF NEW.task_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.task_id AND t.workspace_id=NEW.workspace_id AND t.kind='social_comment') THEN RAISE EXCEPTION 'The response task belongs to this workspace and comment workflow'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER social_comment_guard BEFORE UPDATE OR DELETE ON social_post_comments FOR EACH ROW EXECUTE FUNCTION pp052_comment_guard();
