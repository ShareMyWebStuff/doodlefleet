-- CreateTable
CREATE TABLE "marketing_email_audiences" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "merchant_name" VARCHAR(200) NOT NULL,
    "sender_name" VARCHAR(200) NOT NULL,
    "from_address" VARCHAR(500) NOT NULL,
    "wording_version" INTEGER NOT NULL DEFAULT 1,
    "public_enabled" BOOLEAN NOT NULL DEFAULT true,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_contacts" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "address_key" VARCHAR(64) NOT NULL,
    "email_ciphertext" TEXT,
    "erased_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_permissions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "purpose" VARCHAR(24) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "consent_event_id" UUID,
    "suppression_generation" INTEGER NOT NULL DEFAULT 0,
    "granted_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),

    CONSTRAINT "marketing_email_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_consent_requests" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "purposes" JSONB NOT NULL,
    "privacy_payload" JSONB,
    "suppression_versions" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "delivery_status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "erased_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_consent_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_consent_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "address_key" VARCHAR(64) NOT NULL,
    "purpose" VARCHAR(24) NOT NULL,
    "event" VARCHAR(20) NOT NULL,
    "permission_version" INTEGER NOT NULL,
    "request_id" UUID,
    "privacy_payload" JSONB,
    "erased_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_consent_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_suppressions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "address_key" VARCHAR(64) NOT NULL,
    "purpose" VARCHAR(24) NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "last_withdrawn_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "marketing_email_suppressions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_send_grants" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "purpose" VARCHAR(24) NOT NULL,
    "granted_by_id" TEXT NOT NULL,
    "granted_by_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_send_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_campaigns" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "audience_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "approval_request_id" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_jobs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "initiator_id" TEXT NOT NULL,
    "initiator_name" TEXT NOT NULL,
    "provider_key" VARCHAR(100) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_deliveries" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "address_key" VARCHAR(64) NOT NULL,
    "purpose" VARCHAR(24) NOT NULL,
    "permission_version" INTEGER NOT NULL,
    "consent_event_id" UUID NOT NULL,
    "reference" VARCHAR(100) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'queued',
    "private_payload" JSONB,
    "payload_hash" VARCHAR(64),
    "outbound_started_at" TIMESTAMPTZ(6),
    "idempotency_expires_at" TIMESTAMPTZ(6),
    "provider_message_id" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "lease_token" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempted_at" TIMESTAMPTZ(6),
    "failure_code" VARCHAR(80),
    "next_action" VARCHAR(1000),
    "sent_at" TIMESTAMPTZ(6),
    "erased_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_email_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "job_id" UUID,
    "delivery_id" UUID,
    "action" VARCHAR(40) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "result_id" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_email_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_email_audiences_workspace_idx" ON "marketing_email_audiences"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_audiences_scope_key" ON "marketing_email_audiences"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_contacts_scope_key" ON "marketing_email_contacts"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_contacts_address_key" ON "marketing_email_contacts"("audience_id", "address_key");

-- CreateIndex
CREATE INDEX "marketing_email_permissions_eligible_idx" ON "marketing_email_permissions"("audience_id", "purpose", "status");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_permissions_purpose_key" ON "marketing_email_permissions"("contact_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_consent_requests_token_hash_key" ON "marketing_email_consent_requests"("token_hash");

-- CreateIndex
CREATE INDEX "marketing_email_requests_retention_idx" ON "marketing_email_consent_requests"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "marketing_email_consent_events_retention_idx" ON "marketing_email_consent_events"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_suppressions_identity_key" ON "marketing_email_suppressions"("workspace_id", "address_key", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_grants_scope_key" ON "marketing_email_send_grants"("audience_id", "user_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_campaigns_scope_key" ON "marketing_email_campaigns"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_revisions_approval_request_id_key" ON "marketing_email_revisions"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_revisions_approval_scope_key" ON "marketing_email_revisions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_revisions_scope_key" ON "marketing_email_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_revisions_number_key" ON "marketing_email_revisions"("campaign_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_jobs_revision_id_key" ON "marketing_email_jobs"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_jobs_scope_key" ON "marketing_email_jobs"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_deliveries_reference_key" ON "marketing_email_deliveries"("reference");

-- CreateIndex
CREATE INDEX "marketing_email_deliveries_claim_idx" ON "marketing_email_deliveries"("status", "next_attempt_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_deliveries_scope_key" ON "marketing_email_deliveries"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_deliveries_recipient_key" ON "marketing_email_deliveries"("revision_id", "contact_id");

-- CreateIndex
CREATE INDEX "marketing_email_events_activity_idx" ON "marketing_email_events"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_email_events_request_key" ON "marketing_email_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "marketing_email_audiences" ADD CONSTRAINT "marketing_email_audiences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_contacts" ADD CONSTRAINT "marketing_email_contacts_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_permissions" ADD CONSTRAINT "marketing_email_permissions_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_permissions" ADD CONSTRAINT "marketing_email_permissions_contact_id_workspace_id_fkey" FOREIGN KEY ("contact_id", "workspace_id") REFERENCES "marketing_email_contacts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_consent_requests" ADD CONSTRAINT "marketing_email_consent_requests_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_consent_requests" ADD CONSTRAINT "marketing_email_consent_requests_contact_id_workspace_id_fkey" FOREIGN KEY ("contact_id", "workspace_id") REFERENCES "marketing_email_contacts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_consent_events" ADD CONSTRAINT "marketing_email_consent_events_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_consent_events" ADD CONSTRAINT "marketing_email_consent_events_contact_id_workspace_id_fkey" FOREIGN KEY ("contact_id", "workspace_id") REFERENCES "marketing_email_contacts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_suppressions" ADD CONSTRAINT "marketing_email_suppressions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_send_grants" ADD CONSTRAINT "marketing_email_send_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_send_grants" ADD CONSTRAINT "marketing_email_send_grants_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_campaigns" ADD CONSTRAINT "marketing_email_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_campaigns" ADD CONSTRAINT "marketing_email_campaigns_audience_id_workspace_id_fkey" FOREIGN KEY ("audience_id", "workspace_id") REFERENCES "marketing_email_audiences"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_revisions" ADD CONSTRAINT "marketing_email_revisions_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "marketing_email_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_revisions" ADD CONSTRAINT "marketing_email_revisions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_jobs" ADD CONSTRAINT "marketing_email_jobs_campaign_id_workspace_id_fkey" FOREIGN KEY ("campaign_id", "workspace_id") REFERENCES "marketing_email_campaigns"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_jobs" ADD CONSTRAINT "marketing_email_jobs_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "marketing_email_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_deliveries" ADD CONSTRAINT "marketing_email_deliveries_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "marketing_email_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_deliveries" ADD CONSTRAINT "marketing_email_deliveries_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "marketing_email_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_deliveries" ADD CONSTRAINT "marketing_email_deliveries_contact_id_workspace_id_fkey" FOREIGN KEY ("contact_id", "workspace_id") REFERENCES "marketing_email_contacts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_events" ADD CONSTRAINT "marketing_email_events_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "marketing_email_jobs"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marketing_email_events" ADD CONSTRAINT "marketing_email_events_delivery_id_workspace_id_fkey" FOREIGN KEY ("delivery_id", "workspace_id") REFERENCES "marketing_email_deliveries"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- An approval task is reused; marketing consent never derives from a purchase.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass;
 EXECUTE 'ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check';
 EXECUTE 'ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (subject_kind=''marketing_email'' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND jsonb_typeof(subject_snapshot)=''object'' AND jsonb_typeof(subject_snapshot->''emailContext'')=''object''))';
END $$;
ALTER TABLE marketing_email_permissions ADD CONSTRAINT marketing_email_permission_values CHECK(purpose IN('collection_news','feedback_request') AND status IN('granted','withdrawn') AND version>0 AND suppression_generation>=0 AND(status<>'granted' OR(granted_at IS NOT NULL AND consent_event_id IS NOT NULL)));
ALTER TABLE marketing_email_suppressions ADD CONSTRAINT marketing_email_suppression_values CHECK(purpose IN('collection_news','feedback_request') AND generation>0 AND address_key ~ '^[a-f0-9]{64}$');
ALTER TABLE marketing_email_send_grants ADD CONSTRAINT marketing_email_grant_values CHECK(purpose IN('collection_news','feedback_request') AND expires_at>created_at);
ALTER TABLE marketing_email_consent_events ADD CONSTRAINT marketing_email_consent_event_values CHECK(purpose IN('collection_news','feedback_request') AND event IN('requested','granted','withdrawn') AND permission_version>=0);
ALTER TABLE marketing_email_consent_requests ADD CONSTRAINT marketing_email_consent_request_values CHECK(delivery_status IN('pending','sent','failed') AND jsonb_typeof(purposes)='array' AND jsonb_array_length(purposes) BETWEEN 1 AND 2);
ALTER TABLE marketing_email_jobs ADD CONSTRAINT marketing_email_job_values CHECK(origin IN('fixture','live') AND status IN('queued','running','completed','failed','needs_reconciliation') AND revision>0);
ALTER TABLE marketing_email_deliveries ADD CONSTRAINT marketing_email_delivery_values CHECK(purpose IN('collection_news','feedback_request') AND status IN('queued','running','sent','skipped','failed','needs_reconciliation') AND permission_version>0 AND attempts>=0 AND generation>0 AND((lease_token IS NULL)=(lease_expires_at IS NULL)) AND(status<>'sent' OR(sent_at IS NOT NULL AND provider_message_id IS NOT NULL)) AND(outbound_started_at IS NULL OR(payload_hash IS NOT NULL AND(private_payload IS NOT NULL OR erased_at IS NOT NULL) AND idempotency_expires_at IS NOT NULL)));
CREATE FUNCTION pp054_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Marketing-email evidence retains minimum consent, audit and suppression records'; END IF;
 IF TG_TABLE_NAME='marketing_email_audiences' THEN
  IF(NEW.id,NEW.workspace_id,NEW.name,NEW.merchant_name,NEW.sender_name,NEW.from_address,NEW.wording_version,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.name,OLD.merchant_name,OLD.sender_name,OLD.from_address,OLD.wording_version,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Create a separately consented audience for changed merchant or sender identity'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_suppressions' THEN
  IF(NEW.id,NEW.workspace_id,NEW.address_key,NEW.purpose) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.address_key,OLD.purpose) OR NEW.generation<=OLD.generation OR NEW.last_withdrawn_at<OLD.last_withdrawn_at THEN RAISE EXCEPTION 'A durable suppression cannot be erased, retargeted or rolled back'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_revisions' THEN
  IF(NEW.id,NEW.workspace_id,NEW.campaign_id,NEW.number,NEW.content,NEW.fingerprint,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.campaign_id,OLD.number,OLD.content,OLD.fingerprint,OLD.actor_id,OLD.actor_name,OLD.created_at) OR(OLD.approval_request_id IS NOT NULL AND NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN RAISE EXCEPTION 'An email revision and its exact approval reference are immutable'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_consent_events' THEN
  IF NOT pp_retention_owner(OLD.workspace_id) OR NEW.privacy_payload IS NOT NULL OR NEW.erased_at IS NULL OR(NEW.id,NEW.workspace_id,NEW.audience_id,NEW.contact_id,NEW.address_key,NEW.purpose,NEW.event,NEW.permission_version,NEW.request_id,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.audience_id,OLD.contact_id,OLD.address_key,OLD.purpose,OLD.event,OLD.permission_version,OLD.request_id,OLD.created_at) THEN RAISE EXCEPTION 'Only recorded owner retention may redact consent details while preserving minimum evidence'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_consent_requests' THEN
  IF(NEW.id,NEW.workspace_id,NEW.audience_id,NEW.contact_id,NEW.token_hash,NEW.purposes,NEW.suppression_versions,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.audience_id,OLD.contact_id,OLD.token_hash,OLD.purposes,OLD.suppression_versions,OLD.created_at) OR(OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) OR NEW.expires_at>OLD.expires_at THEN RAISE EXCEPTION 'Consent links retain their exact scope and single-use confirmation'; END IF;
  IF NEW.privacy_payload IS DISTINCT FROM OLD.privacy_payload AND(NOT pp_retention_owner(OLD.workspace_id) OR NEW.privacy_payload IS NOT NULL OR NEW.erased_at IS NULL) THEN RAISE EXCEPTION 'Only recorded retention may redact exact consent wording'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_contacts' THEN
  IF(NEW.id,NEW.workspace_id,NEW.audience_id,NEW.address_key,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.audience_id,OLD.address_key,OLD.created_at) THEN RAISE EXCEPTION 'An email contact retains its workspace and non-reversible identity'; END IF;
  IF NEW.email_ciphertext IS NULL AND(NOT pp_retention_owner(OLD.workspace_id) OR NEW.erased_at IS NULL) THEN RAISE EXCEPTION 'Only recorded retention may erase a contact address'; END IF;
  IF OLD.email_ciphertext IS NOT NULL AND NEW.email_ciphertext IS NOT NULL AND NEW.email_ciphertext IS DISTINCT FROM OLD.email_ciphertext THEN RAISE EXCEPTION 'A contact address cannot silently change'; END IF;
 ELSIF TG_TABLE_NAME='marketing_email_events' THEN RAISE EXCEPTION 'Operational email outcomes and initiating actors are retained';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER marketing_email_audiences_guard BEFORE UPDATE OR DELETE ON marketing_email_audiences FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_suppressions_guard BEFORE UPDATE OR DELETE ON marketing_email_suppressions FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_revisions_guard BEFORE UPDATE OR DELETE ON marketing_email_revisions FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_consent_events_guard BEFORE UPDATE OR DELETE ON marketing_email_consent_events FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_consent_requests_guard BEFORE UPDATE OR DELETE ON marketing_email_consent_requests FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_contacts_guard BEFORE UPDATE OR DELETE ON marketing_email_contacts FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE TRIGGER marketing_email_events_guard BEFORE UPDATE OR DELETE ON marketing_email_events FOR EACH ROW EXECUTE FUNCTION pp054_evidence_guard();
CREATE FUNCTION pp054_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r marketing_email_revisions; c marketing_email_campaigns; owner_value text;
BEGIN
 IF TG_OP='DELETE' THEN IF OLD.subject_kind='marketing_email' THEN RAISE EXCEPTION 'Email approval evidence is retained'; END IF; RETURN OLD; END IF;
 IF NEW.subject_kind<>'marketing_email' THEN RETURN NEW; END IF;
 SELECT * INTO r FROM marketing_email_revisions WHERE id::text=NEW.subject_snapshot->'emailContext'->>'revisionId' AND workspace_id=NEW.workspace_id;
 SELECT * INTO c FROM marketing_email_campaigns WHERE id=r.campaign_id AND workspace_id=r.workspace_id;
 SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR c.id IS NULL OR NEW.title_version<>r.number OR NEW.subject_snapshot->>'fingerprint' IS DISTINCT FROM r.fingerprint OR NEW.subject_snapshot->'content' IS DISTINCT FROM r.content OR NEW.subject_snapshot->'emailContext'->>'campaignId' IS DISTINCT FROM c.id::text THEN RAISE EXCEPTION 'Approve the exact immutable email content, sender and audience purpose'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'pending' OR r.number<>c.current_revision OR NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.requester_id,false) THEN RAISE EXCEPTION 'Request email review with current workspace authority'; END IF;
 ELSE
  IF(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) OR OLD.status<>'pending' THEN RAISE EXCEPTION 'Email approval snapshot and terminal outcome are immutable'; END IF;
  IF NEW.status IN('approved','changes_requested') AND(r.number<>c.current_revision OR NEW.decision_actor_id IS DISTINCT FROM NEW.approver_id OR NOT(pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.decision_actor_id,true) OR EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.decision_actor_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin') AND NEW.authorized_by_id=owner_value AND NEW.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'Only the currently named and authorised reviewer may decide an email revision'; END IF;
 END IF;
 IF NEW.approver_id<>owner_value AND(NEW.authorized_by_id IS DISTINCT FROM owner_value OR NEW.authorized_at IS NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.approver_id AND m.role='reviewer' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.role IN('seller','admin'))) THEN RAISE EXCEPTION 'A Reviewer needs explicit owner authority for this exact email request'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp054_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp054_approval_guard();
CREATE FUNCTION pp054_delivery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j marketing_email_jobs; p marketing_email_permissions; c marketing_email_contacts;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Email delivery identities and outcomes are retained'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT * INTO j FROM marketing_email_jobs WHERE id=NEW.job_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO p FROM marketing_email_permissions WHERE contact_id=NEW.contact_id AND purpose=NEW.purpose AND workspace_id=NEW.workspace_id;
  SELECT * INTO c FROM marketing_email_contacts WHERE id=NEW.contact_id AND workspace_id=NEW.workspace_id;
  IF j.id IS NULL OR p.id IS NULL OR c.id IS NULL OR j.revision_id<>NEW.revision_id OR p.status<>'granted' OR p.version<>NEW.permission_version OR p.consent_event_id IS DISTINCT FROM NEW.consent_event_id OR c.address_key<>NEW.address_key OR NOT j.snapshot->'recipientIds' ? NEW.contact_id::text THEN RAISE EXCEPTION 'Queue one delivery for an explicitly selected, consented recipient and exact revision'; END IF;
 ELSE
  IF(NEW.id,NEW.workspace_id,NEW.job_id,NEW.revision_id,NEW.contact_id,NEW.address_key,NEW.purpose,NEW.permission_version,NEW.consent_event_id,NEW.reference,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.job_id,OLD.revision_id,OLD.contact_id,OLD.address_key,OLD.purpose,OLD.permission_version,OLD.consent_event_id,OLD.reference,OLD.created_at) THEN RAISE EXCEPTION 'A queued recipient identity and permission version are immutable'; END IF;
  IF OLD.outbound_started_at IS NOT NULL AND NEW.outbound_started_at IS DISTINCT FROM OLD.outbound_started_at THEN RAISE EXCEPTION 'An email outbound fence cannot be reset'; END IF;
  IF OLD.payload_hash IS NOT NULL AND NEW.payload_hash IS DISTINCT FROM OLD.payload_hash THEN RAISE EXCEPTION 'An email idempotency key retains its exact payload'; END IF;
  IF OLD.private_payload IS NOT NULL AND NEW.private_payload IS DISTINCT FROM OLD.private_payload AND(NOT pp_retention_owner(OLD.workspace_id) OR NEW.private_payload IS NOT NULL OR NEW.erased_at IS NULL) THEN RAISE EXCEPTION 'Only recorded retention may erase the encrypted delivery payload'; END IF;
  IF OLD.idempotency_expires_at IS NOT NULL AND NEW.idempotency_expires_at IS DISTINCT FROM OLD.idempotency_expires_at AND COALESCE(OLD.failure_code,'') NOT IN('provider_rejected','known_not_sent') THEN RAISE EXCEPTION 'An uncertain delivery cannot renew its idempotency window'; END IF;
  IF OLD.status='sent' AND(NEW.status,NEW.sent_at,NEW.provider_message_id) IS DISTINCT FROM(OLD.status,OLD.sent_at,OLD.provider_message_id) THEN RAISE EXCEPTION 'Confirmed email acceptance remains immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp054_delivery_guard BEFORE INSERT OR UPDATE OR DELETE ON marketing_email_deliveries FOR EACH ROW EXECUTE FUNCTION pp054_delivery_guard();
CREATE FUNCTION pp054_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r marketing_email_revisions; a approval_requests; owner_value text;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Email job snapshots and selected recipients are retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF(NEW.id,NEW.workspace_id,NEW.campaign_id,NEW.revision_id,NEW.revision,NEW.snapshot,NEW.snapshot_hash,NEW.initiator_id,NEW.initiator_name,NEW.provider_key,NEW.origin,NEW.created_at) IS DISTINCT FROM(OLD.id,OLD.workspace_id,OLD.campaign_id,OLD.revision_id,OLD.revision,OLD.snapshot,OLD.snapshot_hash,OLD.initiator_id,OLD.initiator_name,OLD.provider_key,OLD.origin,OLD.created_at) THEN RAISE EXCEPTION 'An email job never changes its revision, provider, actor or recipient selection'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO r FROM marketing_email_revisions WHERE id=NEW.revision_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO a FROM approval_requests WHERE id=r.approval_request_id AND workspace_id=NEW.workspace_id;
 SELECT owner_id INTO owner_value FROM workspaces WHERE id=NEW.workspace_id;
 IF r.id IS NULL OR a.id IS NULL OR a.status<>'approved' OR a.subject_kind<>'marketing_email' OR NEW.campaign_id<>r.campaign_id OR NEW.revision<>r.number OR NEW.snapshot->'content' IS DISTINCT FROM r.content OR NEW.snapshot->>'approvalId' IS DISTINCT FROM a.id OR NEW.snapshot->>'fingerprint' IS DISTINCT FROM r.fingerprint THEN RAISE EXCEPTION 'Queue an exact approved email revision and audience purpose'; END IF;
 IF NOT(pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.initiator_id,true) OR(pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.initiator_id,false) AND EXISTS(SELECT 1 FROM marketing_email_send_grants g WHERE g.workspace_id=NEW.workspace_id AND g.user_id=NEW.initiator_id AND g.audience_id::text=r.content->>'audienceId' AND g.purpose=r.content->>'purpose' AND g.granted_by_id=owner_value AND g.revoked_at IS NULL AND g.expires_at>NEW.created_at))) THEN RAISE EXCEPTION 'The initiating Operator needs explicit current audience-purpose sending authority'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp054_job_guard BEFORE INSERT OR UPDATE OR DELETE ON marketing_email_jobs FOR EACH ROW EXECUTE FUNCTION pp054_job_guard();

CREATE FUNCTION pp054_recipient_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM marketing_email_jobs j JOIN marketing_email_contacts c ON c.id=NEW.contact_id AND c.workspace_id=j.workspace_id JOIN marketing_email_consent_events e ON e.id=NEW.consent_event_id AND e.workspace_id=c.workspace_id AND e.contact_id=c.id WHERE j.id=NEW.job_id AND j.workspace_id=NEW.workspace_id AND j.snapshot->'content'->>'audienceId'=c.audience_id::text AND j.snapshot->'content'->>'purpose'=NEW.purpose AND e.purpose=NEW.purpose AND e.event='granted' AND e.permission_version=NEW.permission_version) THEN RAISE EXCEPTION 'A recipient must have exact audience-purpose consent for this frozen campaign'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pp054_recipient_scope_guard BEFORE INSERT ON marketing_email_deliveries FOR EACH ROW EXECUTE FUNCTION pp054_recipient_scope_guard();


-- PP-054 marketing privacy retention extension
ALTER TABLE governance_retention_policies DROP CONSTRAINT governance_retention_policies_values;
ALTER TABLE governance_retention_policies ADD CONSTRAINT governance_retention_policies_values CHECK(days BETWEEN 1 AND 36500 AND revision>0 AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records','marketing_consent','marketing_deliveries'));
ALTER TABLE governance_retention_previews DROP CONSTRAINT governance_retention_previews_values;
ALTER TABLE governance_retention_previews ADD CONSTRAINT governance_retention_previews_values CHECK(policy_days BETWEEN 1 AND 36500 AND jsonb_typeof(candidates)='array' AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records','marketing_consent','marketing_deliveries'));
ALTER TABLE governance_retention_holds DROP CONSTRAINT governance_retention_holds_values;
ALTER TABLE governance_retention_holds ADD CONSTRAINT governance_retention_holds_values CHECK(length(btrim(reason))>0 AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records','marketing_consent','marketing_deliveries') AND (released_at IS NULL AND released_by_id IS NULL AND release_reason IS NULL OR released_at IS NOT NULL AND released_by_id IS NOT NULL AND length(btrim(release_reason))>0));

CREATE FUNCTION pp_marketing_retention_eligible(wid TEXT,kind TEXT,subject TEXT,cutoff TIMESTAMPTZ,at_time TIMESTAMPTZ) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
DECLARE c marketing_email_contacts; d marketing_email_deliveries;
BEGIN
 IF EXISTS(SELECT 1 FROM governance_retention_holds WHERE workspace_id=wid AND data_class=kind AND subject_id=subject AND released_at IS NULL) THEN RETURN false; END IF;
 IF kind='marketing_deliveries' THEN
  SELECT * INTO d FROM marketing_email_deliveries WHERE workspace_id=wid AND id::text=subject;
  RETURN d.id IS NOT NULL AND d.created_at<=cutoff AND d.updated_at<=cutoff AND(d.sent_at IS NULL OR d.sent_at<=cutoff) AND d.status IN('sent','skipped','failed') AND(d.lease_expires_at IS NULL OR d.lease_expires_at<=at_time) AND(d.outbound_started_at IS NULL OR d.provider_message_id IS NOT NULL OR COALESCE(d.failure_code,'') IN('provider_rejected','known_not_sent'));
 ELSIF kind='marketing_consent' THEN
  SELECT * INTO c FROM marketing_email_contacts WHERE workspace_id=wid AND id::text=subject;
  RETURN c.id IS NOT NULL AND c.created_at<=cutoff
   AND NOT EXISTS(SELECT 1 FROM marketing_email_permissions p WHERE p.workspace_id=wid AND p.contact_id=c.id AND(p.status='granted' OR p.granted_at>cutoff OR p.withdrawn_at>cutoff))
   AND NOT EXISTS(SELECT 1 FROM marketing_email_consent_requests r WHERE r.workspace_id=wid AND r.contact_id=c.id AND(r.created_at>cutoff OR r.confirmed_at>cutoff OR r.expires_at>cutoff OR r.confirmed_at IS NULL AND r.expires_at>at_time))
   AND NOT EXISTS(SELECT 1 FROM marketing_email_consent_events e WHERE e.workspace_id=wid AND e.contact_id=c.id AND e.created_at>cutoff)
   AND NOT EXISTS(SELECT 1 FROM marketing_email_deliveries x WHERE x.workspace_id=wid AND x.contact_id=c.id AND(x.status IN('queued','running','needs_reconciliation') OR x.lease_expires_at>at_time))
   AND NOT EXISTS(SELECT 1 FROM marketing_email_permissions p WHERE p.workspace_id=wid AND p.contact_id=c.id AND p.status='withdrawn' AND p.granted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM marketing_email_suppressions s WHERE s.workspace_id=wid AND s.address_key=c.address_key AND s.purpose=p.purpose));
 END IF;
 RETURN false;
END $$;

CREATE OR REPLACE FUNCTION pp_retention_subject(wid TEXT,kind TEXT,subject TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT CASE kind
 WHEN 'abandoned_artwork_uploads' THEN EXISTS(SELECT 1 FROM artwork_uploads WHERE workspace_id=wid AND id::text=subject)
 WHEN 'artwork_versions' THEN EXISTS(SELECT 1 FROM artwork_versions WHERE workspace_id=wid AND id::text=subject)
 WHEN 'customer_cases' THEN EXISTS(SELECT 1 FROM customer_cases WHERE workspace_id=wid AND id::text=subject)
 WHEN 'financial_records' THEN EXISTS(SELECT 1 FROM transaction_entries WHERE workspace_id=wid AND id::text=subject)
 WHEN 'marketing_consent' THEN EXISTS(SELECT 1 FROM marketing_email_contacts WHERE workspace_id=wid AND id::text=subject)
 WHEN 'marketing_deliveries' THEN EXISTS(SELECT 1 FROM marketing_email_deliveries WHERE workspace_id=wid AND id::text=subject)
 ELSE false END
$$;

CREATE OR REPLACE FUNCTION pp_retention_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE preview governance_retention_previews; deletion governance_retention_deletions; selected JSONB; actor TEXT;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retention decisions, previews and outcomes are retained';END IF;
 IF NOT pp_retention_owner(NEW.workspace_id) THEN RAISE EXCEPTION 'Current verified merchant owner authority is required for retention';END IF;
 actor:=current_setting('peppypress.retention_actor',true);
 IF TG_TABLE_NAME='governance_retention_policies' THEN
  IF NEW.actor_id<>actor THEN RAISE EXCEPTION 'Policy actor must match the authenticated owner';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['days','revision','actor_id','actor_name','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['days','revision','actor_id','actor_name','updated_at']) OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'A policy change creates the next retained revision';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_previews' THEN
  IF TG_OP<>'INSERT' OR NEW.actor_id<>actor OR NEW.cutoff_at>NEW.created_at OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.candidates) c WHERE NOT pp_retention_subject(NEW.workspace_id,NEW.data_class,c->>'subjectId') OR jsonb_typeof(c->'eligible')<>'boolean' OR jsonb_typeof(c->'reason')<>'string' OR (NEW.data_class NOT IN('abandoned_artwork_uploads','marketing_consent','marketing_deliveries') AND c->>'eligible'='true')) THEN RAISE EXCEPTION 'Preview candidates are immutable and belong to the exact workspace data class';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_holds' THEN
  IF TG_OP='INSERT' THEN
   IF NEW.actor_id<>actor OR NEW.released_at IS NOT NULL OR NOT pp_retention_subject(NEW.workspace_id,NEW.data_class,NEW.subject_id) THEN RAISE EXCEPTION 'A named owner records a hold on an exact workspace subject';END IF;
  ELSE
   IF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR NEW.released_by_id<>actor OR (to_jsonb(NEW)-ARRAY['released_at','released_by_id','release_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['released_at','released_by_id','release_reason']) THEN RAISE EXCEPTION 'Hold reasons remain immutable; a separately attributed release is required';END IF;
  END IF;
 ELSIF TG_TABLE_NAME='governance_retention_deletions' THEN
  SELECT * INTO preview FROM governance_retention_previews WHERE id=NEW.preview_id AND workspace_id=NEW.workspace_id;
  IF preview.id IS NULL OR preview.data_class NOT IN('abandoned_artwork_uploads','marketing_consent','marketing_deliveries') THEN RAISE EXCEPTION 'Only a retained exact-workspace staging preview can be confirmed';END IF;
  IF TG_OP='INSERT' AND (NEW.actor_id<>actor OR NEW.status<>'pending' OR NEW.completed_at IS NOT NULL) THEN RAISE EXCEPTION 'Deletion begins with an authenticated pending intent';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['status','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at']) OR OLD.status='completed' AND NEW IS DISTINCT FROM OLD) THEN RAISE EXCEPTION 'A completed deletion and its original attribution cannot be rewritten';END IF;
  IF NEW.status='completed' AND EXISTS(SELECT 1 FROM governance_retention_items WHERE deletion_id=NEW.id AND workspace_id=NEW.workspace_id AND status IN('pending','failed')) THEN RAISE EXCEPTION 'Unfinished items prevent a completed deletion';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_items' THEN
  SELECT * INTO deletion FROM governance_retention_deletions WHERE id=NEW.deletion_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO preview FROM governance_retention_previews WHERE id=deletion.preview_id AND workspace_id=NEW.workspace_id;
  SELECT c INTO selected FROM jsonb_array_elements(preview.candidates) c WHERE c->>'subjectId'=NEW.subject_id LIMIT 1;
  IF deletion.id IS NULL OR selected IS NULL OR NOT pp_retention_subject(NEW.workspace_id,preview.data_class,NEW.subject_id) THEN RAISE EXCEPTION 'A deletion item identifies one retained candidate from the same workspace';END IF;
  IF TG_OP='INSERT' AND (NEW.status NOT IN('pending','held') OR NEW.status='pending' AND selected->>'eligible'<>'true' OR NEW.attempts<>0) THEN RAISE EXCEPTION 'Only eligible preview candidates may begin a removal attempt';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['status','reason','attempts','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','reason','attempts','completed_at']) OR OLD.status IN('deleted','held') AND NEW IS DISTINCT FROM OLD OR NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1) THEN RAISE EXCEPTION 'Completed removals and holds remain retained; retries cannot repeat terminal items';END IF;
  IF NEW.status='deleted' AND preview.data_class='abandoned_artwork_uploads' AND (NOT EXISTS(SELECT 1 FROM artwork_uploads u WHERE u.workspace_id=NEW.workspace_id AND u.id::text=NEW.subject_id AND u.status<>'completed' AND u.created_at<=preview.cutoff_at AND u.expires_at+interval '24 hours'<=(current_setting('peppypress.retention_now',true))::timestamptz AND (u.operation_expires_at IS NULL OR u.operation_expires_at<=(current_setting('peppypress.retention_now',true))::timestamptz)) OR EXISTS(SELECT 1 FROM governance_retention_holds WHERE workspace_id=NEW.workspace_id AND data_class='abandoned_artwork_uploads' AND subject_id=NEW.subject_id AND released_at IS NULL) OR EXISTS(SELECT 1 FROM artwork_versions WHERE workspace_id=NEW.workspace_id AND upload_id::text=NEW.subject_id)) THEN RAISE EXCEPTION 'Current holds and immutable master references prevent disposal';END IF;
  IF NEW.status='deleted' AND preview.data_class IN('marketing_consent','marketing_deliveries') AND(
   NOT pp_marketing_retention_eligible(NEW.workspace_id,preview.data_class,NEW.subject_id,preview.cutoff_at,(current_setting('peppypress.retention_now',true))::timestamptz)
   OR preview.data_class='marketing_deliveries' AND NOT EXISTS(SELECT 1 FROM marketing_email_deliveries d WHERE d.workspace_id=NEW.workspace_id AND d.id::text=NEW.subject_id AND d.erased_at IS NOT NULL AND(d.private_payload IS NULL OR d.private_payload='null'::jsonb))
   OR preview.data_class='marketing_consent' AND(NOT EXISTS(SELECT 1 FROM marketing_email_contacts c WHERE c.workspace_id=NEW.workspace_id AND c.id::text=NEW.subject_id AND c.erased_at IS NOT NULL AND c.email_ciphertext IS NULL) OR EXISTS(SELECT 1 FROM marketing_email_consent_requests r WHERE r.workspace_id=NEW.workspace_id AND r.contact_id::text=NEW.subject_id AND(r.erased_at IS NULL OR r.privacy_payload IS NOT NULL AND r.privacy_payload<>'null'::jsonb)) OR EXISTS(SELECT 1 FROM marketing_email_consent_events e WHERE e.workspace_id=NEW.workspace_id AND e.contact_id::text=NEW.subject_id AND(e.erased_at IS NULL OR e.privacy_payload IS NOT NULL AND e.privacy_payload<>'null'::jsonb)))
  ) THEN RAISE EXCEPTION 'Current marketing holds, active consent and unresolved outcomes prevent disposal; private redaction must be confirmed'; END IF;
 ELSIF TG_TABLE_NAME='governance_retention_mutations' THEN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Retention retry receipts are immutable';END IF;
 END IF;
 RETURN NEW;
END $$;
