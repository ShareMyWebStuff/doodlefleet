-- PP030 additive launch pilots, retained evidence, recovery and exact decisions.
BEGIN;

CREATE TABLE "launch_pilots" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "entries" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_pilots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_evidence" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "listing_id" TEXT,
    "data" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "approval_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_evidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_defects" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "listing_id" TEXT,
    "source_evidence_id" UUID,
    "issue" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "severity" VARCHAR(16) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "assignee_id" TEXT NOT NULL,
    "assignee_name" TEXT NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "resolution" VARCHAR(4000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "cycle_started_at" TIMESTAMPTZ(6) NOT NULL,
    "task_id" TEXT,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_defects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_defect_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "defect_id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "event" VARCHAR(30) NOT NULL,
    "data" JSONB NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_defect_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "launch_signoffs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "approval_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "note" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "launch_signoffs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "launch_pilots_shop_created_idx" ON "launch_pilots"("workspace_id", "shop_id", "created_at");

CREATE UNIQUE INDEX "launch_pilots_scope_key" ON "launch_pilots"("id", "workspace_id");

CREATE UNIQUE INDEX "launch_pilots_shop_number_key" ON "launch_pilots"("shop_id", "number");

CREATE UNIQUE INDEX "launch_pilots_request_key" ON "launch_pilots"("workspace_id", "request_key");

CREATE UNIQUE INDEX "launch_evidence_approval_id_key" ON "launch_evidence"("approval_id");

CREATE INDEX "launch_evidence_pilot_kind_sequence_idx" ON "launch_evidence"("pilot_id", "kind", "sequence");

CREATE UNIQUE INDEX "launch_evidence_request_key" ON "launch_evidence"("workspace_id", "request_key");

CREATE UNIQUE INDEX "launch_defects_task_id_key" ON "launch_defects"("task_id");

CREATE INDEX "launch_defects_pilot_state_idx" ON "launch_defects"("pilot_id", "status", "severity");

CREATE UNIQUE INDEX "launch_defects_scope_key" ON "launch_defects"("id", "workspace_id");

CREATE UNIQUE INDEX "launch_defects_request_key" ON "launch_defects"("workspace_id", "request_key");

CREATE UNIQUE INDEX "launch_defects_source_issue_key" ON "launch_defects"("source_evidence_id", "issue");

CREATE INDEX "launch_defect_events_defect_sequence_idx" ON "launch_defect_events"("defect_id", "sequence");

CREATE UNIQUE INDEX "launch_defect_events_request_key" ON "launch_defect_events"("workspace_id", "request_key");

CREATE UNIQUE INDEX "launch_signoffs_approval_id_key" ON "launch_signoffs"("approval_id");

CREATE UNIQUE INDEX "launch_signoffs_fingerprint_key" ON "launch_signoffs"("pilot_id", "fingerprint");

CREATE UNIQUE INDEX "launch_signoffs_number_key" ON "launch_signoffs"("pilot_id", "number");

CREATE UNIQUE INDEX "launch_signoffs_request_key" ON "launch_signoffs"("workspace_id", "request_key");

ALTER TABLE "launch_pilots" ADD CONSTRAINT "launch_pilots_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_evidence" ADD CONSTRAINT "launch_evidence_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "launch_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_evidence" ADD CONSTRAINT "launch_evidence_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approval_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_defects" ADD CONSTRAINT "launch_defects_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "launch_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_defects" ADD CONSTRAINT "launch_defects_source_evidence_id_fkey" FOREIGN KEY ("source_evidence_id") REFERENCES "launch_evidence"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_defects" ADD CONSTRAINT "launch_defects_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_defect_events" ADD CONSTRAINT "launch_defect_events_defect_id_workspace_id_fkey" FOREIGN KEY ("defect_id", "workspace_id") REFERENCES "launch_defects"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_signoffs" ADD CONSTRAINT "launch_signoffs_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "launch_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "launch_signoffs" ADD CONSTRAINT "launch_signoffs_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approval_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Preserve all existing task and approval subjects while adding dedicated launch records.
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (
  (kind='checklist' AND checklist_source_id IN ('01.07','04.08','16.03')) OR
  (kind='approval' AND checklist_source_id='PP005') OR
  (kind='launch_checklist' AND checklist_source_id='PP030')
);
ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check;
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (
  (subject_kind='title' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NULL) OR
  (subject_kind='personalisation' AND listing_id IS NOT NULL AND personalisation_revision_id IS NOT NULL AND personalisation_preview_id IS NOT NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_spend' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_quality' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NOT NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='pricing' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NOT NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='listing_publication' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind IN ('launch_spend','launch_signoff') AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object' AND COALESCE(jsonb_typeof(subject_snapshot->'launchContext')='object',false) AND status='approved')
);

ALTER TABLE launch_pilots ADD CONSTRAINT launch_pilots_shape_check CHECK(number>0 AND version>0 AND jsonb_typeof(entries)='array' AND jsonb_array_length(entries) BETWEEN 1 AND 5);
ALTER TABLE launch_evidence ADD CONSTRAINT launch_evidence_kind_check CHECK(kind IN ('inspection','spend','order','tracking','recovery') AND jsonb_typeof(data)='object' AND ((kind='spend' AND approval_id IS NOT NULL) OR (kind<>'spend' AND approval_id IS NULL)));
ALTER TABLE launch_defects ADD CONSTRAINT launch_defects_state_check CHECK(severity IN ('critical','major','minor') AND status IN ('open','in_progress','resolved') AND version>0 AND cycle>0 AND length(trim(next_action))>0 AND (status<>'resolved' OR length(trim(resolution))>0));

CREATE FUNCTION pp_launch_pilot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry jsonb;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Launch pilot selections and evidence are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='INSERT' THEN
    IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the current verified workspace owner may select a launch pilot'; END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(NEW.entries))<>(SELECT count(DISTINCT item->>'listingId') FROM jsonb_array_elements(NEW.entries) item) THEN RAISE EXCEPTION 'A pilot contains one exact publication per listing'; END IF;
    FOR entry IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
      IF NOT EXISTS(SELECT 1 FROM etsy_publish_jobs j JOIN etsy_external_listings l ON l.workspace_id=j.workspace_id AND l.shop_id=j.shop_id AND l.listing_id=j.listing_id AND l.external_shop_id=j.external_shop_id AND l.external_listing_id=j.external_listing_id
        WHERE j.id::text=entry->>'publicationJobId' AND j.workspace_id=NEW.workspace_id AND j.shop_id=NEW.shop_id AND j.listing_id=entry->>'listingId' AND j.external_shop_id=entry->>'externalShopId' AND j.external_listing_id=entry->>'externalListingId' AND j.fingerprint=entry->>'publicationFingerprint' AND j.approval_revision=(entry->>'publicationRevision')::integer AND j.status='published' AND j.remote_state='active' AND j.verified_at IS NOT NULL
        AND EXISTS(SELECT 1 FROM etsy_publish_events e WHERE e.job_id=j.id AND e.event='etsy_identity_observed' AND e.details->'payload'->>'state'='active' AND e.details->'payload'->>'listingId'=j.external_listing_id))
      THEN RAISE EXCEPTION 'Each pilot item requires its exact confirmed live publication for this shop'; END IF;
    END LOOP;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.shop_id,NEW.number,NEW.entries,NEW.fingerprint,NEW.request_key,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.number,OLD.entries,OLD.fingerprint,OLD.request_key,OLD.actor_id,OLD.actor_name,OLD.created_at) OR NEW.version<>OLD.version+1 OR NEW.updated_at<=OLD.updated_at
    THEN RAISE EXCEPTION 'A fixed pilot selection is immutable; later selections create a new pilot'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_pilots_guard BEFORE INSERT OR UPDATE OR DELETE ON launch_pilots FOR EACH ROW EXECUTE FUNCTION pp_launch_pilot_guard();

CREATE FUNCTION pp_launch_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent launch_pilots%ROWTYPE;
DECLARE linked launch_evidence%ROWTYPE;
DECLARE approved approval_requests%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Recorded launch evidence is append-only'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  SELECT * INTO parent FROM launch_pilots WHERE id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only the current verified owner may record this exact launch evidence'; END IF;
  IF NEW.listing_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(parent.entries) entry WHERE entry->>'listingId'=NEW.listing_id) THEN RAISE EXCEPTION 'Launch evidence belongs to an exact listing in this fixed shop pilot'; END IF;
  IF NEW.kind='inspection' THEN
    IF NEW.listing_id IS NULL OR NEW.data->>'device' NOT IN ('desktop','mobile') OR NEW.data->>'outcome' NOT IN ('passed','issues_found') OR NEW.data->>'hero' NOT IN ('correct','wrong','not_checked') OR NEW.data->>'price' NOT IN ('correct','wrong','not_checked') OR NEW.data->>'variants' NOT IN ('correct','wrong','not_checked') OR NEW.data->'inspected'<>'true'::jsonb
      OR NEW.data->>'outcome'='passed' AND (NEW.data->>'hero'<>'correct' OR NEW.data->>'price'<>'correct' OR NEW.data->>'variants'<>'correct')
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(parent.entries) entry WHERE entry->>'listingId'=NEW.listing_id AND entry->>'publicationJobId'=NEW.data->>'publicationJobId' AND entry->>'externalListingId'=NEW.data->>'externalListingId')
    THEN RAISE EXCEPTION 'A buyer inspection must identify and inspect the exact pilot listing and device'; END IF;
  ELSIF NEW.kind='spend' THEN
    SELECT * INTO approved FROM approval_requests WHERE id=NEW.approval_id;
    IF approved.id IS NULL OR approved.workspace_id<>NEW.workspace_id OR approved.subject_kind<>'launch_spend' OR approved.status<>'approved' OR approved.decision_actor_id<>NEW.actor_id OR approved.decision_at<>NEW.created_at OR approved.subject_snapshot->'launchContext'->>'pilotId'<>NEW.pilot_id::text OR approved.subject_snapshot->'launchContext'->>'shopId'<>parent.shop_id OR approved.subject_snapshot->'launchContext'->>'fingerprint'<>NEW.fingerprint
      OR approved.subject_snapshot->'authorization' IS DISTINCT FROM (NEW.data-'authorizedById'-'authorizedByName'-'routePermitted') OR NEW.data->'routePermitted'<>'true'::jsonb OR jsonb_typeof(NEW.data->'amountMinor')<>'number' OR (NEW.data->>'amountMinor')::numeric<0 OR NEW.data->>'currency' NOT IN ('GBP','EUR','USD','CAD','AUD')
    THEN RAISE EXCEPTION 'Test spend requires the exact explicit owner authorization, route and currency'; END IF;
  ELSIF NEW.kind='order' THEN
    SELECT * INTO linked FROM launch_evidence WHERE id::text=NEW.data->>'spendId' AND workspace_id=NEW.workspace_id AND pilot_id=NEW.pilot_id AND kind='spend';
    IF NEW.listing_id IS NULL OR linked.id IS NULL OR NEW.data->'placedExternally'<>'true'::jsonb OR NEW.data->>'currency' IS DISTINCT FROM linked.data->>'currency' OR NEW.data->>'orderReference' !~ '[0-9]' OR length(trim(NEW.data->>'reference'))=0
      OR (SELECT COALESCE(sum((e.data->>'amountMinor')::numeric),0) FROM launch_evidence e WHERE e.pilot_id=NEW.pilot_id AND e.kind='order' AND e.data->>'spendId'=linked.id::text)+(NEW.data->>'amountMinor')::numeric>(linked.data->>'amountMinor')::numeric
      OR EXISTS(SELECT 1 FROM launch_evidence e WHERE e.pilot_id=NEW.pilot_id AND e.kind='order' AND e.data->>'orderReference'=NEW.data->>'orderReference')
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(parent.entries) entry WHERE entry->>'listingId'=NEW.listing_id AND entry->>'externalListingId'=NEW.data->>'externalListingId')
    THEN RAISE EXCEPTION 'An actual pilot test order must fit its exact approved spend and retained shop listing'; END IF;
  ELSIF NEW.kind='tracking' THEN
    SELECT * INTO linked FROM launch_evidence WHERE id::text=NEW.data->>'orderEvidenceId' AND workspace_id=NEW.workspace_id AND pilot_id=NEW.pilot_id AND kind='order';
    IF linked.id IS NULL OR NEW.listing_id IS DISTINCT FROM linked.listing_id OR NEW.data->'issued'<>'true'::jsonb OR NEW.data->>'trackingReference' !~ '[0-9]' OR length(trim(NEW.data->>'reference'))=0 THEN RAISE EXCEPTION 'Tracking-issued evidence must relate to the actual recorded pilot test order'; END IF;
  ELSIF NEW.kind='recovery' THEN
    IF NOT EXISTS(SELECT 1 FROM launch_defects d WHERE d.id::text=NEW.data->>'defectId' AND d.workspace_id=NEW.workspace_id AND d.pilot_id=NEW.pilot_id AND d.listing_id IS NOT DISTINCT FROM NEW.listing_id AND d.status<>'resolved' AND d.cycle=(NEW.data->>'cycle')::integer AND NEW.created_at>d.cycle_started_at)
      OR NEW.data->'recheckedLive'<>'true'::jsonb OR length(trim(NEW.data->>'pausedScope'))=0 OR length(trim(NEW.data->>'restoredOnEtsy'))=0 OR length(trim(NEW.data->>'recheckReference'))=0 OR jsonb_typeof(NEW.data->'checked')<>'array' OR jsonb_array_length(NEW.data->'checked')=0
    THEN RAISE EXCEPTION 'Recovery requires current-cycle pause, Etsy restoration and an explicit actual live recheck'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON launch_evidence FOR EACH ROW EXECUTE FUNCTION pp_launch_evidence_guard();

CREATE FUNCTION pp_launch_defect_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent launch_pilots%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Launch defects and recovery history are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  SELECT * INTO parent FROM launch_pilots WHERE id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR NOT EXISTS(SELECT 1 FROM "user" u JOIN workspaces w ON w.id=NEW.workspace_id WHERE u.id=NEW.assignee_id AND u."emailVerified" AND NOT u.banned AND (u.id=w.owner_id AND u.role='seller' OR u.role IN ('seller','admin') AND EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=u.id AND m.role='operator')))
    OR NEW.listing_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(parent.entries) entry WHERE entry->>'listingId'=NEW.listing_id)
    OR NEW.task_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.task_id AND t.workspace_id=NEW.workspace_id AND t.kind='launch_checklist' AND t.checklist_source_id='PP030')
  THEN RAISE EXCEPTION 'A launch defect needs an exact pilot listing, eligible responsible person and dedicated work item'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.source_evidence_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM launch_evidence e WHERE e.id=NEW.source_evidence_id AND e.workspace_id=NEW.workspace_id AND e.pilot_id=NEW.pilot_id AND e.listing_id IS NOT DISTINCT FROM NEW.listing_id AND e.kind='inspection' AND (NEW.issue IN ('hero','price','variants') AND e.data->>NEW.issue='wrong' AND NEW.severity='critical' OR NEW.issue='other' AND e.data->>'outcome'='issues_found')) THEN RAISE EXCEPTION 'An inspection defect retains the exact affected evidence and severity'; END IF;
    IF NEW.version<>1 OR NEW.cycle<>1 OR NEW.status<>'open' OR NEW.cycle_started_at<>NEW.created_at THEN RAISE EXCEPTION 'A defect begins with its first unresolved recovery cycle'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.listing_id,NEW.source_evidence_id,NEW.issue,NEW.title,NEW.severity,NEW.task_id,NEW.request_key,NEW.fingerprint,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.listing_id,OLD.source_evidence_id,OLD.issue,OLD.title,OLD.severity,OLD.task_id,OLD.request_key,OLD.fingerprint,OLD.created_at) OR NEW.version<>OLD.version+1 OR NEW.updated_at<=OLD.updated_at THEN RAISE EXCEPTION 'Launch defect identity and severity are immutable; each state change retains a new version'; END IF;
    IF OLD.status='resolved' AND NEW.status<>'resolved' THEN
      IF NEW.cycle<>OLD.cycle+1 OR NEW.cycle_started_at<>NEW.updated_at THEN RAISE EXCEPTION 'Reopening starts a fresh recovery cycle'; END IF;
    ELSIF (NEW.cycle,NEW.cycle_started_at) IS DISTINCT FROM (OLD.cycle,OLD.cycle_started_at) THEN RAISE EXCEPTION 'A recovery cycle changes only when the resolved defect is reopened'; END IF;
    IF NEW.status='resolved' AND NEW.severity='critical' AND NOT EXISTS(SELECT 1 FROM launch_evidence e WHERE e.workspace_id=NEW.workspace_id AND e.pilot_id=NEW.pilot_id AND e.kind='recovery' AND e.data->>'defectId'=NEW.id::text AND (e.data->>'cycle')::integer=NEW.cycle AND e.data->'recheckedLive'='true'::jsonb AND e.created_at>NEW.cycle_started_at) THEN RAISE EXCEPTION 'A critical defect cannot resolve without fresh current-cycle live recovery evidence'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_defects_guard BEFORE INSERT OR UPDATE OR DELETE ON launch_defects FOR EACH ROW EXECUTE FUNCTION pp_launch_defect_guard();

CREATE FUNCTION pp_launch_defect_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Launch defect status and recovery history are append-only'; END IF;
  IF NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) OR NOT EXISTS(SELECT 1 FROM launch_defects d WHERE d.id=NEW.defect_id AND d.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'Only the verified owner records this scoped defect history'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_defect_events_guard BEFORE INSERT OR UPDATE OR DELETE ON launch_defect_events FOR EACH ROW EXECUTE FUNCTION pp_launch_defect_event_guard();

CREATE FUNCTION pp_launch_signoff_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent launch_pilots%ROWTYPE;
DECLARE approved approval_requests%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Exact launch-readiness sign-offs are immutable'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  SELECT * INTO parent FROM launch_pilots WHERE id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO approved FROM approval_requests WHERE id=NEW.approval_id;
  IF parent.id IS NULL OR NOT pp_etsy_import_owner(NEW.workspace_id,NEW.actor_id) OR approved.id IS NULL OR approved.workspace_id<>NEW.workspace_id OR approved.subject_kind<>'launch_signoff' OR approved.status<>'approved' OR approved.decision_actor_id<>NEW.actor_id OR approved.decision_at<>NEW.created_at
    OR approved.subject_snapshot->'launchContext'->>'pilotId'<>NEW.pilot_id::text OR approved.subject_snapshot->'launchContext'->>'shopId'<>parent.shop_id OR approved.subject_snapshot->'launchContext'->>'fingerprint'<>NEW.fingerprint OR (approved.subject_snapshot-'launchContext') IS DISTINCT FROM NEW.snapshot
    OR NEW.snapshot->'pilot'->>'id'<>NEW.pilot_id::text OR NEW.snapshot->'pilot'->>'shopId'<>parent.shop_id OR NEW.snapshot->'pilot'->'entries' IS DISTINCT FROM parent.entries
    OR EXISTS(SELECT 1 FROM launch_pilots p WHERE p.shop_id=parent.shop_id AND p.workspace_id=NEW.workspace_id AND p.number>parent.number)
    OR EXISTS(SELECT 1 FROM launch_defects d JOIN launch_pilots p ON p.id=d.pilot_id AND p.workspace_id=d.workspace_id WHERE d.workspace_id=NEW.workspace_id AND p.shop_id=parent.shop_id AND d.severity='critical' AND d.status<>'resolved')
  THEN RAISE EXCEPTION 'Launch sign-off requires the exact current pilot, owner approval and no unresolved shop-critical defect'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER launch_signoffs_guard BEFORE INSERT OR UPDATE OR DELETE ON launch_signoffs FOR EACH ROW EXECUTE FUNCTION pp_launch_signoff_guard();

COMMIT;
