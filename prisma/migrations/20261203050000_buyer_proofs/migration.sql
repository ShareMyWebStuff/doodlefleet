-- PP033 exact private production proofs and buyer decisions.
BEGIN;

CREATE TABLE "buyer_proof_states" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID NOT NULL,
    "current_version_id" UUID,
    "correction_required" BOOLEAN NOT NULL DEFAULT false,
    "revision_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_states_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buyer_proof_versions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "state_id" UUID NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "input_fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "production_render_id" UUID NOT NULL,
    "preview_render_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "revision_reason" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buyer_proof_links" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "channel" VARCHAR(30) NOT NULL,
    "reference" VARCHAR(2000) NOT NULL,
    "sender_id" TEXT NOT NULL,
    "sender_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buyer_proof_decisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "decision" VARCHAR(30) NOT NULL,
    "comment" VARCHAR(4000) NOT NULL,
    "production_reference" VARCHAR(500) NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_decisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buyer_proof_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "state_id" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "request_key" UUID,
    "request_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buyer_proof_reminders" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "sent_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(1000),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_proof_reminders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "buyer_proof_states_line_id_key" ON "buyer_proof_states"("line_id");

CREATE INDEX "buyer_proof_states_order_idx" ON "buyer_proof_states"("workspace_id", "order_id");

CREATE UNIQUE INDEX "buyer_proof_states_line_scope_key" ON "buyer_proof_states"("line_id", "workspace_id");

CREATE UNIQUE INDEX "buyer_proof_states_scope_key" ON "buyer_proof_states"("id", "workspace_id");

CREATE INDEX "buyer_proof_versions_queue_idx" ON "buyer_proof_versions"("workspace_id", "created_at");

CREATE UNIQUE INDEX "buyer_proof_versions_scope_key" ON "buyer_proof_versions"("id", "workspace_id");

CREATE UNIQUE INDEX "buyer_proof_versions_number_key" ON "buyer_proof_versions"("state_id", "number");

CREATE UNIQUE INDEX "buyer_proof_versions_request_key" ON "buyer_proof_versions"("workspace_id", "request_key");

CREATE UNIQUE INDEX "buyer_proof_links_token_hash_key" ON "buyer_proof_links"("token_hash");

CREATE INDEX "buyer_proof_links_history_idx" ON "buyer_proof_links"("version_id", "sent_at");

CREATE UNIQUE INDEX "buyer_proof_links_request_key" ON "buyer_proof_links"("workspace_id", "request_key");

CREATE UNIQUE INDEX "buyer_proof_decisions_version_id_key" ON "buyer_proof_decisions"("version_id");

CREATE UNIQUE INDEX "buyer_proof_decisions_version_scope_key" ON "buyer_proof_decisions"("version_id", "workspace_id");

CREATE UNIQUE INDEX "buyer_proof_decisions_request_key" ON "buyer_proof_decisions"("workspace_id", "request_key");

CREATE UNIQUE INDEX "buyer_proof_events_sequence_key" ON "buyer_proof_events"("sequence");

CREATE INDEX "buyer_proof_events_history_idx" ON "buyer_proof_events"("state_id", "sequence");

CREATE UNIQUE INDEX "buyer_proof_events_request_key" ON "buyer_proof_events"("workspace_id", "request_key");

CREATE UNIQUE INDEX "buyer_proof_reminders_version_id_key" ON "buyer_proof_reminders"("version_id");

CREATE INDEX "buyer_proof_reminders_due_idx" ON "buyer_proof_reminders"("status", "due_at");

CREATE UNIQUE INDEX "buyer_proof_reminders_version_scope_key" ON "buyer_proof_reminders"("version_id", "workspace_id");

ALTER TABLE "buyer_proof_states" ADD CONSTRAINT "buyer_proof_states_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_versions" ADD CONSTRAINT "buyer_proof_versions_state_id_workspace_id_fkey" FOREIGN KEY ("state_id", "workspace_id") REFERENCES "buyer_proof_states"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_versions" ADD CONSTRAINT "buyer_proof_versions_production_render_id_workspace_id_fkey" FOREIGN KEY ("production_render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_versions" ADD CONSTRAINT "buyer_proof_versions_preview_render_id_workspace_id_fkey" FOREIGN KEY ("preview_render_id", "workspace_id") REFERENCES "artwork_renders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_links" ADD CONSTRAINT "buyer_proof_links_version_id_workspace_id_fkey" FOREIGN KEY ("version_id", "workspace_id") REFERENCES "buyer_proof_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_decisions" ADD CONSTRAINT "buyer_proof_decisions_version_id_workspace_id_fkey" FOREIGN KEY ("version_id", "workspace_id") REFERENCES "buyer_proof_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_decisions" ADD CONSTRAINT "buyer_proof_decisions_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "buyer_proof_links"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_events" ADD CONSTRAINT "buyer_proof_events_state_id_workspace_id_fkey" FOREIGN KEY ("state_id", "workspace_id") REFERENCES "buyer_proof_states"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "buyer_proof_reminders" ADD CONSTRAINT "buyer_proof_reminders_version_id_workspace_id_fkey" FOREIGN KEY ("version_id", "workspace_id") REFERENCES "buyer_proof_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE artwork_renders DROP CONSTRAINT artwork_renders_state_check;
ALTER TABLE artwork_renders ADD CONSTRAINT artwork_renders_state_check CHECK (COALESCE((
  status IN ('queued','running','completed','failed') AND attempt_count >= 0 AND retry_attempt BETWEEN 0 AND 3 AND
  jsonb_typeof(settings) = 'object' AND settings_hash ~ '^[a-f0-9]{64}$' AND
  ((COALESCE(settings->>'kind','preview') = 'preview' AND output_key LIKE 'artwork-previews/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' IN ('print-preview','print-full') AND output_key LIKE 'artwork-prints/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' = 'scene' AND output_key LIKE 'scene-images/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' = 'buyer-proof-production' AND output_key LIKE 'buyer-proof-files/' || workspace_id || '/' || id::text || '/%') OR
   (settings->>'kind' = 'buyer-proof-preview' AND output_key LIKE 'buyer-proof-previews/' || workspace_id || '/' || id::text || '/%')) AND
  ((status = 'running' AND lease_id IS NOT NULL AND lease_expires_at IS NOT NULL) OR (status <> 'running' AND lease_id IS NULL AND lease_expires_at IS NULL)) AND
  ((status = 'completed' AND output_byte_size IS NOT NULL AND output_width IS NOT NULL AND output_height IS NOT NULL AND output_sha256 IS NOT NULL AND output_content_type IS NOT NULL AND output_byte_size BETWEEN 1 AND 104857600 AND output_sha256 ~ '^[a-f0-9]{64}$' AND completed_at IS NOT NULL AND last_error IS NULL AND
    ((COALESCE(settings->>'kind','preview') IN ('preview','print-preview','buyer-proof-preview') AND output_width BETWEEN 1 AND 1600 AND output_height BETWEEN 1 AND 1600 AND output_content_type = 'image/png' AND (COALESCE(settings->>'kind','preview')<>'buyer-proof-preview' OR output_byte_size<=16777216)) OR
     (settings->>'kind' IN ('print-full','buyer-proof-production') AND output_width > 0 AND output_height > 0 AND output_width::bigint * output_height::bigint <= 200000000 AND output_content_type IN ('image/png','image/jpeg')) OR
     (settings->>'kind' = 'scene' AND output_width BETWEEN 1 AND 2400 AND output_height BETWEEN 1 AND 2400 AND output_byte_size <= 33554432 AND output_content_type = 'image/png'))) OR
   (status <> 'completed' AND output_byte_size IS NULL AND output_width IS NULL AND output_height IS NULL AND output_sha256 IS NULL AND output_content_type IS NULL AND completed_at IS NULL))
), false));



CREATE FUNCTION pp_buyer_proof_authorised(workspace_value text, actor_value text DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT current_setting('peppypress.buyer_proof_workspace',true)=workspace_value
 AND pp_etsy_import_owner(workspace_value,current_setting('peppypress.buyer_proof_actor',true))
 AND (actor_value IS NULL OR actor_value=current_setting('peppypress.buyer_proof_actor',true));
$$;

ALTER TABLE buyer_proof_states ADD CONSTRAINT buyer_proof_states_values_check CHECK(revision_count>=0);
ALTER TABLE buyer_proof_versions ADD CONSTRAINT buyer_proof_versions_values_check CHECK(number>0 AND input_fingerprint ~ '^[a-f0-9]{64}$' AND snapshot_hash ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND length(trim(revision_reason))>0 AND jsonb_typeof(snapshot)='object' AND production_render_id<>preview_render_id);
ALTER TABLE buyer_proof_links ADD CONSTRAINT buyer_proof_links_values_check CHECK(token_hash ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND channel='manual_share' AND expires_at>created_at AND (sent_at IS NULL OR sent_at>=created_at) AND length(trim(reference))>0);
ALTER TABLE buyer_proof_decisions ADD CONSTRAINT buyer_proof_decisions_values_check CHECK(decision IN ('approved','changes_requested') AND (decision<>'changes_requested' OR length(trim(comment))>0) AND content_hash ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND length(trim(production_reference))>0);
ALTER TABLE buyer_proof_events ADD CONSTRAINT buyer_proof_events_values_check CHECK(event IN ('generated','link_prepared','shared','reopened','render_retried','approved','changes_requested','reminder_due') AND jsonb_typeof(data)='object' AND (request_key IS NULL)=(request_fingerprint IS NULL));
ALTER TABLE buyer_proof_reminders ADD CONSTRAINT buyer_proof_reminders_values_check CHECK(status IN ('pending','sent','suppressed','failed') AND attempts BETWEEN 0 AND 3 AND (status='sent')=(sent_at IS NOT NULL));

CREATE FUNCTION pp_buyer_proof_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent etsy_order_transactions%ROWTYPE;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Buyer proof history is retained'; END IF;
 SELECT t.* INTO parent FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=NEW.line_id AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id;
 IF parent.id IS NULL OR NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id),false) THEN RAISE EXCEPTION 'Only the current owner changes an exact purchased line proof'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.order_id,NEW.line_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.order_id,OLD.line_id,OLD.created_at) THEN RAISE EXCEPTION 'Proof state retains its purchased line'; END IF;
 IF NEW.current_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM buyer_proof_versions v WHERE v.id=NEW.current_version_id AND v.state_id=NEW.id AND v.workspace_id=NEW.workspace_id AND v.line_id=NEW.line_id AND v.number=NEW.revision_count+1) THEN RAISE EXCEPTION 'The current proof identifies this exact line version'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_state_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_states FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_state_guard();

CREATE FUNCTION pp_buyer_proof_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent buyer_proof_states%ROWTYPE;
DECLARE purchased etsy_order_transactions%ROWTYPE;
DECLARE chosen personalisation_versions%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Production proof versions are immutable'; END IF;
 SELECT * INTO parent FROM buyer_proof_states WHERE id=NEW.state_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO purchased FROM etsy_order_transactions WHERE id=NEW.line_id AND workspace_id=NEW.workspace_id;
 SELECT v.* INTO chosen FROM personalisation_versions v JOIN personalisation_templates p ON p.id=v.template_id AND p.workspace_id=v.workspace_id WHERE v.id=NEW.policy_version_id AND v.workspace_id=NEW.workspace_id AND p.listing_id=purchased.listing_id AND v.effective_at<=purchased.purchase_at;
 IF parent.id IS NULL OR parent.line_id<>NEW.line_id OR parent.order_id<>NEW.order_id OR chosen.id IS NULL OR NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id,NEW.requester_id),false)
  OR EXISTS(SELECT 1 FROM personalisation_versions v WHERE v.template_id=chosen.template_id AND v.effective_at>chosen.effective_at AND v.effective_at<=purchased.purchase_at)
  OR NEW.number<>(parent.revision_count+CASE WHEN parent.current_version_id IS NULL THEN 1 ELSE 2 END)
  OR NEW.number-1>(chosen.snapshot->'policy'->>'revisionAllowance')::integer
  OR NEW.snapshot->'policy' IS DISTINCT FROM chosen.snapshot
  OR NOT EXISTS(SELECT 1 FROM artwork_renders p JOIN artwork_renders v ON v.id=NEW.preview_render_id AND v.workspace_id=p.workspace_id WHERE p.id=NEW.production_render_id AND p.workspace_id=NEW.workspace_id AND p.settings->>'kind'='buyer-proof-production' AND v.settings->>'kind'='buyer-proof-preview' AND p.settings->>'proofId'=NEW.id::text AND v.settings->>'proofId'=NEW.id::text AND p.settings->>'lineId'=NEW.line_id::text AND v.settings->>'productionRenderId'=p.id::text AND p.input_version_id::text=NEW.snapshot->'policy'->'print'->>'versionId')
  OR NOT EXISTS(SELECT 1 FROM render_jobs j WHERE j.id=NEW.job_id AND j.workspace_id=NEW.workspace_id AND j.requester_id=NEW.requester_id)
 THEN RAISE EXCEPTION 'A proof pins the purchase-time policy, exact render pair and agreed revision allowance'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_version_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_versions FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_version_guard();

CREATE FUNCTION pp_buyer_proof_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Private proof sharing history is retained'; END IF;
 IF NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id,NEW.sender_id),false) THEN RAISE EXCEPTION 'Only the current owner prepares or confirms private sharing'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.version_id,NEW.token_hash,NEW.expires_at,NEW.channel,NEW.sender_id,NEW.sender_name,NEW.request_key,NEW.request_fingerprint,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.version_id,OLD.token_hash,OLD.expires_at,OLD.channel,OLD.sender_id,OLD.sender_name,OLD.request_key,OLD.request_fingerprint,OLD.created_at) OR OLD.sent_at IS NOT NULL AND (NEW.sent_at,NEW.reference) IS DISTINCT FROM (OLD.sent_at,OLD.reference) OR OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN RAISE EXCEPTION 'A private link retains its exact version, expiry and confirmed share'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_link_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_links FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_link_guard();

CREATE FUNCTION pp_buyer_proof_decision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE version_row buyer_proof_versions%ROWTYPE;
DECLARE link_row buyer_proof_links%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Buyer decisions are immutable'; END IF;
 SELECT * INTO version_row FROM buyer_proof_versions WHERE id=NEW.version_id AND workspace_id=NEW.workspace_id AND line_id=NEW.line_id;
 SELECT * INTO link_row FROM buyer_proof_links WHERE id=NEW.link_id AND version_id=NEW.version_id AND workspace_id=NEW.workspace_id;
 IF version_row.id IS NULL OR link_row.id IS NULL OR link_row.revoked_at IS NOT NULL OR link_row.sent_at IS NULL OR link_row.expires_at<=NEW.created_at OR NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id),false)
  OR current_setting('peppypress.buyer_proof_link',true) IS DISTINCT FROM NEW.link_id::text
  OR NOT EXISTS(SELECT 1 FROM buyer_proof_states s WHERE s.id=version_row.state_id AND s.current_version_id=NEW.version_id AND NOT s.correction_required)
  OR EXISTS(SELECT 1 FROM orders o WHERE o.id=version_row.order_id AND o.workspace_id=NEW.workspace_id AND o.status='cancelled')
  OR NOT EXISTS(SELECT 1 FROM artwork_renders p JOIN artwork_renders v ON v.id=version_row.preview_render_id AND v.workspace_id=p.workspace_id WHERE p.id=version_row.production_render_id AND p.workspace_id=NEW.workspace_id AND p.status='completed' AND v.status='completed' AND p.output_key=NEW.production_reference AND p.output_sha256=NEW.content_hash)
 THEN RAISE EXCEPTION 'A buyer decides only a current eligible unexpired exact production file'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_decision_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_decisions FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_decision_guard();

CREATE FUNCTION pp_buyer_proof_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' OR NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id,NEW.actor_id),false) THEN RAISE EXCEPTION 'Proof events are append-only current-authority observations'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_event_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_events FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_event_guard();

CREATE FUNCTION pp_buyer_proof_reminder_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Proof reminder history is retained'; END IF;
 IF NOT COALESCE(pp_buyer_proof_authorised(NEW.workspace_id),false) AND NOT (TG_OP='UPDATE' AND NEW.status='suppressed' AND current_setting('peppypress.buyer_proof_worker',true)='on') THEN RAISE EXCEPTION 'Proof reminders follow an authorised share and current eligibility'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.version_id,NEW.due_at,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.version_id,OLD.due_at,OLD.created_at) OR OLD.status='sent' AND (NEW.status,NEW.sent_at) IS DISTINCT FROM (OLD.status,OLD.sent_at)) THEN RAISE EXCEPTION 'The first confirmed share anchors one logical reminder and retains successful delivery'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER buyer_proof_reminder_guard BEFORE INSERT OR UPDATE OR DELETE ON buyer_proof_reminders FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_reminder_guard();

COMMIT;
