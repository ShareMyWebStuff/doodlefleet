-- CreateTable
CREATE TABLE "marketing_campaigns" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "goal" VARCHAR(4000) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_campaign_products" (
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,

    CONSTRAINT "marketing_campaign_products_pkey" PRIMARY KEY ("campaign_id","product_id")
);

-- CreateTable
CREATE TABLE "marketing_entries" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_entry_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entry_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "creative" JSONB,
    "fingerprint" VARCHAR(64) NOT NULL,
    "listing_id" TEXT,
    "shop_id" TEXT,
    "media_pack_version_id" UUID,
    "planned_at" TIMESTAMPTZ(6),
    "approval_request_id" TEXT,
    "ready_at" TIMESTAMPTZ(6),
    "ready_by_id" TEXT,
    "ready_by_name" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "change_summary" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_entry_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID,
    "entry_id" UUID,
    "revision" INTEGER,
    "action" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_campaigns_workspace_updated_idx" ON "marketing_campaigns"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_campaigns_scope_key" ON "marketing_campaigns"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "marketing_entries_campaign_idx" ON "marketing_entries"("workspace_id", "campaign_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_entries_scope_key" ON "marketing_entries"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_entry_revisions_approval_request_id_key" ON "marketing_entry_revisions"("approval_request_id");

-- CreateIndex
CREATE INDEX "marketing_entry_revisions_calendar_idx" ON "marketing_entry_revisions"("workspace_id", "planned_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_entry_revisions_number_key" ON "marketing_entry_revisions"("entry_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_entry_revisions_scope_key" ON "marketing_entry_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_entry_revisions_approval_scope_key" ON "marketing_entry_revisions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE INDEX "marketing_events_entry_idx" ON "marketing_events"("workspace_id", "entry_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_events_request_key" ON "marketing_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_campaign_products" ADD CONSTRAINT "marketing_campaign_products_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "marketing_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_campaign_products" ADD CONSTRAINT "marketing_campaign_products_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_campaign_products" ADD CONSTRAINT "marketing_campaign_products_product_id_workspace_id_fkey" FOREIGN KEY ("product_id", "workspace_id") REFERENCES "products"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entries" ADD CONSTRAINT "marketing_entries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entries" ADD CONSTRAINT "marketing_entries_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "marketing_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_entry_id_workspace_id_fkey" FOREIGN KEY ("entry_id", "workspace_id") REFERENCES "marketing_entries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_media_pack_version_id_workspace__fkey" FOREIGN KEY ("media_pack_version_id", "workspace_id") REFERENCES "media_pack_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_entry_revisions" ADD CONSTRAINT "marketing_entry_revisions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_events" ADD CONSTRAINT "marketing_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- Exact entry content remains immutable while decisions/readiness are recorded separately.
CREATE FUNCTION pp051_entry_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Calendar creative revisions are retained history'; END IF;
 IF (to_jsonb(NEW) - ARRAY['approval_request_id','ready_at','ready_by_id','ready_by_name']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['approval_request_id','ready_at','ready_by_id','ready_by_name']) THEN RAISE EXCEPTION 'Calendar creative revisions are immutable'; END IF;
 IF OLD.approval_request_id IS NOT NULL AND NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id THEN RAISE EXCEPTION 'Calendar approval reference is immutable'; END IF;
 IF OLD.ready_at IS NOT NULL AND (NEW.ready_at IS DISTINCT FROM OLD.ready_at OR NEW.ready_by_id IS DISTINCT FROM OLD.ready_by_id OR NEW.ready_by_name IS DISTINCT FROM OLD.ready_by_name) THEN RAISE EXCEPTION 'Original calendar readiness evidence is retained'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp051_entry_revision_immutable BEFORE UPDATE OR DELETE ON marketing_entry_revisions FOR EACH ROW EXECUTE FUNCTION pp051_entry_revision_immutable();
CREATE FUNCTION pp051_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Calendar action history is append only'; END $$;
CREATE TRIGGER pp051_event_immutable BEFORE UPDATE OR DELETE ON marketing_events FOR EACH ROW EXECUTE FUNCTION pp051_event_immutable();
CREATE FUNCTION pp051_current_revision_valid() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE target marketing_entries; BEGIN
 SELECT * INTO target FROM marketing_entries WHERE id = (CASE WHEN TG_TABLE_NAME='marketing_entries' THEN to_jsonb(NEW)->>'id' ELSE to_jsonb(NEW)->>'entry_id' END)::uuid;
 IF target.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM marketing_entry_revisions WHERE entry_id=target.id AND workspace_id=target.workspace_id AND number=target.current_revision) THEN RAISE EXCEPTION 'Calendar current revision must exist in its workspace'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER pp051_entry_current_valid AFTER INSERT OR UPDATE ON marketing_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp051_current_revision_valid();
CREATE CONSTRAINT TRIGGER pp051_revision_current_valid AFTER INSERT ON marketing_entry_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp051_current_revision_valid();

-- Keep every pre-existing approval subject check, adding one scoped calendar subject.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass;
 EXECUTE 'ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check';
 EXECUTE 'ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (subject_kind=''campaign_entry'' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND jsonb_typeof(subject_snapshot)=''object'' AND jsonb_typeof(subject_snapshot->''calendarContext'')=''object''))';
END $$;
CREATE FUNCTION pp051_calendar_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r marketing_entry_revisions; e marketing_entries; owner_value text;
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.subject_kind='campaign_entry' THEN RAISE EXCEPTION 'Calendar approval evidence is retained'; END IF; RETURN OLD; END IF;
 IF NEW.subject_kind<>'campaign_entry' THEN RETURN NEW; END IF;
 SELECT * INTO r FROM marketing_entry_revisions WHERE id::text=NEW.subject_snapshot->'calendarContext'->>'revisionId' AND workspace_id=NEW.workspace_id;
 SELECT * INTO e FROM marketing_entries WHERE id=r.entry_id AND workspace_id=r.workspace_id;
 SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR e.id IS NULL OR NEW.title_version<>r.number OR NEW.subject_snapshot->>'fingerprint' IS DISTINCT FROM r.fingerprint OR NEW.subject_snapshot->'content' IS DISTINCT FROM r.content OR NEW.subject_snapshot->'calendarContext'->>'entryId' IS DISTINCT FROM e.id::text OR NEW.subject_snapshot->'calendarContext'->>'campaignId' IS DISTINCT FROM e.campaign_id::text OR NEW.subject_snapshot->'creative'->>'sha256' IS DISTINCT FROM r.creative->>'sha256' OR NEW.subject_snapshot->'creative'->'crop' IS DISTINCT FROM r.creative->'crop' THEN RAISE EXCEPTION 'Calendar approval pins its exact immutable creative, wording and entry revision'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'pending' OR r.number<>e.current_revision OR NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.requester_id,false) THEN RAISE EXCEPTION 'Request review for a current calendar revision with scoped authority'; END IF;
 ELSE
  IF (NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) OR OLD.status<>'pending' THEN RAISE EXCEPTION 'Calendar approval snapshot and terminal outcome are immutable'; END IF;
  IF NEW.status IN('approved','changes_requested') AND (r.number<>e.current_revision OR NEW.decision_actor_id IS DISTINCT FROM NEW.approver_id OR NOT (pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.decision_actor_id,true) OR EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.decision_actor_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin') AND NEW.authorized_by_id=owner_value AND NEW.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'Only the named current merchant approver may decide this exact calendar revision'; END IF;
 END IF;
 IF NEW.approver_id<>owner_value AND (NEW.authorized_by_id IS DISTINCT FROM owner_value OR NEW.authorized_at IS NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.approver_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin'))) THEN RAISE EXCEPTION 'A named Reviewer needs explicit owner authority for this exact calendar request'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp051_calendar_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp051_calendar_approval_guard();
