-- PP032 private buyer evidence, assigned release holds and exact proof observations.
BEGIN;

CREATE UNIQUE INDEX "etsy_order_transactions_scope_key" ON "etsy_order_transactions"("id", "workspace_id");

CREATE TABLE "order_buyer_evidence" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "receipt_id" UUID NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6),
    "payload" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "reference" VARCHAR(2000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_buyer_evidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_readiness_holds" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "title" VARCHAR(240) NOT NULL,
    "message" VARCHAR(4000) NOT NULL,
    "next_action" VARCHAR(4000) NOT NULL,
    "href" VARCHAR(1000) NOT NULL,
    "assignee_id" TEXT,
    "assignee_name" TEXT,
    "team" VARCHAR(120),
    "task_id" UUID,
    "source_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "order_readiness_holds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_readiness_hold_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "hold_id" UUID NOT NULL,
    "event" VARCHAR(30) NOT NULL,
    "data" JSONB NOT NULL,
    "request_key" UUID,
    "request_fingerprint" VARCHAR(64),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_readiness_hold_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_proof_evidence" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "input_fingerprint" VARCHAR(64) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "approved_at" TIMESTAMPTZ(6) NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_proof_evidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "order_buyer_evidence_sequence_key" ON "order_buyer_evidence"("sequence");

CREATE INDEX "order_buyer_evidence_history_idx" ON "order_buyer_evidence"("order_id", "sequence");

CREATE UNIQUE INDEX "order_buyer_evidence_request_key" ON "order_buyer_evidence"("workspace_id", "request_key");

CREATE UNIQUE INDEX "order_readiness_holds_task_id_key" ON "order_readiness_holds"("task_id");

CREATE INDEX "order_readiness_holds_order_idx" ON "order_readiness_holds"("workspace_id", "order_id", "status");

CREATE UNIQUE INDEX "order_readiness_holds_line_code_key" ON "order_readiness_holds"("line_id", "code");

CREATE UNIQUE INDEX "order_readiness_holds_scope_key" ON "order_readiness_holds"("id", "workspace_id");

CREATE UNIQUE INDEX "order_readiness_hold_events_sequence_key" ON "order_readiness_hold_events"("sequence");

CREATE INDEX "order_readiness_hold_events_history_idx" ON "order_readiness_hold_events"("hold_id", "sequence");

CREATE UNIQUE INDEX "order_readiness_hold_events_request_key" ON "order_readiness_hold_events"("workspace_id", "request_key");

CREATE INDEX "order_proof_evidence_history_idx" ON "order_proof_evidence"("line_id", "created_at");

CREATE UNIQUE INDEX "order_proof_evidence_request_key" ON "order_proof_evidence"("workspace_id", "request_key");

CREATE UNIQUE INDEX "order_proof_evidence_input_key" ON "order_proof_evidence"("line_id", "policy_version_id", "input_fingerprint");

ALTER TABLE "order_buyer_evidence" ADD CONSTRAINT "order_buyer_evidence_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_buyer_evidence" ADD CONSTRAINT "order_buyer_evidence_receipt_id_workspace_id_fkey" FOREIGN KEY ("receipt_id", "workspace_id") REFERENCES "etsy_order_receipts"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_readiness_holds" ADD CONSTRAINT "order_readiness_holds_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_readiness_holds" ADD CONSTRAINT "order_readiness_holds_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_readiness_hold_events" ADD CONSTRAINT "order_readiness_hold_events_hold_id_workspace_id_fkey" FOREIGN KEY ("hold_id", "workspace_id") REFERENCES "order_readiness_holds"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_proof_evidence" ADD CONSTRAINT "order_proof_evidence_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "order_proof_evidence" ADD CONSTRAINT "order_proof_evidence_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Extend the existing work queue without inventing listings for unmatched orders.
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (
  (kind='checklist' AND checklist_source_id IN ('01.07','04.08','16.03')) OR
  (kind='approval' AND checklist_source_id='PP005') OR
  (kind='launch_checklist' AND checklist_source_id='PP030') OR
  (kind='order_hold' AND checklist_source_id='PP032')
);
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK(kind IN ('approval','order_hold') OR listing_id IS NOT NULL);

CREATE FUNCTION pp_order_readiness_authorised(workspace_value text,order_value text,actor_value text DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT current_setting('peppypress.order_readiness_order',true)=order_value
    AND pp_etsy_import_owner(workspace_value,current_setting('peppypress.order_readiness_actor',true))
    AND (actor_value IS NULL OR actor_value=current_setting('peppypress.order_readiness_actor',true))
    AND EXISTS(SELECT 1 FROM orders o JOIN etsy_order_receipts r ON r.order_id=o.id AND r.workspace_id=o.workspace_id
      WHERE o.id=order_value AND o.workspace_id=workspace_value);
$$;
CREATE FUNCTION pp_order_readiness_assignee(workspace_value text,person_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT person_value IS NULL OR EXISTS(SELECT 1 FROM "user" u JOIN workspaces w ON w.id=workspace_value WHERE u.id=person_value
    AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND (u.id=w.owner_id AND u.role='seller'
      OR u.role IN ('seller','admin') AND EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=u.id AND m.role='operator')));
$$;

ALTER TABLE order_buyer_evidence ADD CONSTRAINT order_buyer_evidence_values_check CHECK(source IN ('merchant','etsy') AND length(trim(reference))>0 AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(payload)='object' AND (source='etsy')=(source_updated_at IS NOT NULL));
ALTER TABLE order_readiness_holds ADD CONSTRAINT order_readiness_holds_values_check CHECK(status IN ('open','resolved') AND (status='resolved')=(resolved_at IS NOT NULL) AND (assignee_id IS NOT NULL OR COALESCE(length(trim(team)),0)>0) AND code ~ '^[a-z][a-z0-9_]{0,79}$' AND length(trim(title))>0 AND length(trim(message))>0 AND length(trim(next_action))>0 AND source_fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE order_readiness_hold_events ADD CONSTRAINT order_readiness_hold_events_values_check CHECK(event IN ('opened','updated','reopened','resolved','assigned') AND jsonb_typeof(data)='object' AND (request_key IS NULL)=(request_fingerprint IS NULL) AND (request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$'));
ALTER TABLE order_proof_evidence ADD CONSTRAINT order_proof_evidence_values_check CHECK(input_fingerprint ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND length(trim(evidence))>0 AND approved_at<=created_at);

CREATE FUNCTION pp_order_buyer_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE answer record;
DECLARE address_field text;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Private buyer evidence is append-only'; END IF;
  IF NOT COALESCE(pp_order_readiness_authorised(NEW.workspace_id,NEW.order_id,NEW.actor_id),false)
    OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts r WHERE r.id=NEW.receipt_id AND r.order_id=NEW.order_id AND r.workspace_id=NEW.workspace_id)
  THEN RAISE EXCEPTION 'Only the current verified owner records buyer details for this exact receipt'; END IF;
  IF NOT COALESCE(NEW.payload->>'addressAvailability' IN ('available','unknown'),false) OR NOT COALESCE(NEW.payload->>'addressSource' IN ('merchant','etsy','unknown'),false)
    OR NEW.source='merchant' AND NEW.payload->>'addressSource'<>'merchant'
    OR jsonb_typeof(NEW.payload->'address') IS DISTINCT FROM 'object' OR jsonb_typeof(NEW.payload->'gift') IS DISTINCT FROM 'object'
    OR jsonb_typeof(NEW.payload->'personalisation') IS DISTINCT FROM 'object'
    OR NEW.payload->'gift'->'isGift' IS NULL OR jsonb_typeof(NEW.payload->'gift'->'isGift') NOT IN ('boolean','null')
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.payload) k WHERE k NOT IN ('addressSource','addressAvailability','address','gift','personalisation','sourceFingerprint','ambiguousPersonalisation'))
  THEN RAISE EXCEPTION 'Private buyer details retain explicit source, address availability, gift status and per-transaction wording'; END IF;
  FOR address_field IN SELECT unnest(ARRAY['name','firstLine','secondLine','city','region','postalCode','countryIso']) LOOP
    IF jsonb_typeof(NEW.payload->'address'->address_field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Each recorded address field has an explicit value or empty unknown value'; END IF;
  END LOOP;
  IF NEW.payload->'address'->>'countryIso'<>'' AND NEW.payload->'address'->>'countryIso' !~ '^[A-Z]{2}$' THEN RAISE EXCEPTION 'Buyer country uses its explicit two-letter code'; END IF;
  FOR answer IN SELECT key,value FROM jsonb_each(NEW.payload->'personalisation') LOOP
    IF jsonb_typeof(answer.value) IS DISTINCT FROM 'string' OR length(answer.value#>>'{}')>4000 OR NOT EXISTS(SELECT 1 FROM etsy_order_transactions t WHERE t.receipt_id=NEW.receipt_id AND t.workspace_id=NEW.workspace_id AND t.transaction_id=answer.key)
    THEN RAISE EXCEPTION 'Buyer wording belongs to an exact transaction on this receipt'; END IF;
  END LOOP;
  IF NEW.payload ? 'ambiguousPersonalisation' THEN
    IF jsonb_typeof(NEW.payload->'ambiguousPersonalisation') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Ambiguous buyer answers retain their exact transaction IDs'; END IF;
    FOR answer IN SELECT value FROM jsonb_array_elements(NEW.payload->'ambiguousPersonalisation') LOOP
      IF jsonb_typeof(answer.value) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM etsy_order_transactions t WHERE t.receipt_id=NEW.receipt_id AND t.workspace_id=NEW.workspace_id AND t.transaction_id=answer.value#>>'{}') THEN RAISE EXCEPTION 'Ambiguous buyer wording belongs to an exact transaction on this receipt'; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_buyer_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON order_buyer_evidence FOR EACH ROW EXECUTE FUNCTION pp_order_buyer_evidence_guard();

CREATE FUNCTION pp_order_readiness_hold_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Readiness holds and their history are retained'; END IF;
  IF NOT COALESCE(pp_order_readiness_authorised(NEW.workspace_id,NEW.order_id),false)
    OR NOT EXISTS(SELECT 1 FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=NEW.line_id AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id)
  THEN RAISE EXCEPTION 'Only the current verified owner evaluates this exact purchased line'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'open' OR NEW.resolved_at IS NOT NULL OR NOT pp_order_readiness_assignee(NEW.workspace_id,NEW.assignee_id) THEN RAISE EXCEPTION 'A derived order hold begins open with an eligible responsible person'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.order_id,NEW.line_id,NEW.code,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.order_id,OLD.line_id,OLD.code,OLD.created_at)
      OR OLD.task_id IS NOT NULL AND NEW.task_id IS DISTINCT FROM OLD.task_id
      OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id AND NOT pp_order_readiness_assignee(NEW.workspace_id,NEW.assignee_id)
    THEN RAISE EXCEPTION 'An order hold retains its exact line, code, task and historical assignment'; END IF;
  END IF;
  IF NEW.task_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.task_id::text AND t.workspace_id=NEW.workspace_id AND t.kind='order_hold' AND t.checklist_source_id='PP032') THEN RAISE EXCEPTION 'A readiness hold uses its dedicated workspace work item'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_readiness_holds_guard BEFORE INSERT OR UPDATE OR DELETE ON order_readiness_holds FOR EACH ROW EXECUTE FUNCTION pp_order_readiness_hold_guard();

CREATE FUNCTION pp_order_readiness_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent order_readiness_holds%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Readiness hold history is append-only'; END IF;
  SELECT * INTO parent FROM order_readiness_holds WHERE id=NEW.hold_id AND workspace_id=NEW.workspace_id;
  IF parent.id IS NULL OR NOT COALESCE(pp_order_readiness_authorised(NEW.workspace_id,parent.order_id,NEW.actor_id),false)
    OR NEW.event IN ('opened','updated','reopened') AND parent.status<>'open'
    OR NEW.event='resolved' AND parent.status<>'resolved'
  THEN RAISE EXCEPTION 'A hold event records its current scoped owner-authorised transition'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_readiness_hold_events_guard BEFORE INSERT OR UPDATE OR DELETE ON order_readiness_hold_events FOR EACH ROW EXECUTE FUNCTION pp_order_readiness_event_guard();

CREATE FUNCTION pp_order_proof_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE purchased etsy_order_transactions%ROWTYPE;
DECLARE chosen personalisation_versions%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Buyer proof approval evidence is immutable'; END IF;
  SELECT t.* INTO purchased FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=NEW.line_id AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id;
  SELECT v.* INTO chosen FROM personalisation_versions v JOIN personalisation_templates p ON p.id=v.template_id AND p.workspace_id=v.workspace_id WHERE v.id=NEW.policy_version_id AND v.workspace_id=NEW.workspace_id AND p.listing_id=purchased.listing_id AND v.effective_at<=purchased.purchase_at;
  IF purchased.id IS NULL OR chosen.id IS NULL OR NOT COALESCE(pp_order_readiness_authorised(NEW.workspace_id,NEW.order_id,NEW.actor_id),false)
    OR chosen.snapshot->'policy'->'buyerApprovalRequired' IS DISTINCT FROM 'true'::jsonb OR NEW.approved_at<purchased.purchase_at
    OR EXISTS(SELECT 1 FROM personalisation_versions v WHERE v.template_id=chosen.template_id AND v.effective_at>chosen.effective_at AND v.effective_at<=purchased.purchase_at)
  THEN RAISE EXCEPTION 'Buyer approval evidence is bound to this exact line and the policy effective at its purchase time'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_proof_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON order_proof_evidence FOR EACH ROW EXECUTE FUNCTION pp_order_proof_guard();

CREATE FUNCTION pp_order_hold_task_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_value text:=current_setting('peppypress.order_readiness_order',true);
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.kind='order_hold' THEN RAISE EXCEPTION 'Order readiness work history is retained'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.kind='order_hold' OR TG_OP='UPDATE' AND OLD.kind='order_hold' THEN
    IF NEW.kind<>'order_hold' OR NOT COALESCE(pp_order_readiness_authorised(NEW.workspace_id,order_value),false) THEN RAISE EXCEPTION 'Ordinary task changes cannot resolve or mutate an order readiness hold'; END IF;
    IF TG_OP='UPDATE' AND NEW.listing_id IS DISTINCT FROM OLD.listing_id THEN RAISE EXCEPTION 'An order work item retains its original optional listing hint and canonical order-line context'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_hold_task_guard BEFORE INSERT OR UPDATE OR DELETE ON workspace_tasks FOR EACH ROW EXECUTE FUNCTION pp_order_hold_task_guard();

-- The canonical hold is inserted before its task and the link is filled in
-- within the same transaction. Verify their complete, final state at commit.
CREATE FUNCTION pp_order_hold_final_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE final_hold order_readiness_holds%ROWTYPE;
DECLARE related workspace_tasks%ROWTYPE;
BEGIN
  SELECT * INTO final_hold FROM order_readiness_holds WHERE id=NEW.id;
  SELECT * INTO related FROM workspace_tasks WHERE id=final_hold.task_id::text;
  IF related.id IS NULL OR related.workspace_id<>final_hold.workspace_id OR related.kind<>'order_hold' OR related.checklist_source_id<>'PP032'
    OR related.listing_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM listings l WHERE l.id=related.listing_id AND l.workspace_id=final_hold.workspace_id)
    OR related.assignee_id IS DISTINCT FROM final_hold.assignee_id
    OR related.status<>(CASE WHEN final_hold.status='resolved' THEN 'completed' ELSE 'blocked' END)
    OR NOT EXISTS(SELECT 1 FROM workspace_task_events e WHERE e.task_id=related.id AND e.event='created' AND e.details->'orderHoldContext'->>'holdId'=final_hold.id::text AND e.details->'orderHoldContext'->>'orderId'=final_hold.order_id AND e.details->'orderHoldContext'->>'lineId'=final_hold.line_id::text)
  THEN RAISE EXCEPTION 'The readiness work item mirrors its exact canonical line hold without granting buyer-data access'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER order_readiness_hold_final_guard AFTER INSERT OR UPDATE ON order_readiness_holds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_order_hold_final_guard();

CREATE FUNCTION pp_order_task_final_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='order_hold' AND NOT EXISTS(SELECT 1 FROM order_readiness_holds h WHERE h.task_id::text=NEW.id AND h.workspace_id=NEW.workspace_id AND h.order_id=current_setting('peppypress.order_readiness_order',true)) THEN RAISE EXCEPTION 'An order work item requires its actual canonical readiness hold'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER order_hold_task_final_guard AFTER INSERT OR UPDATE ON workspace_tasks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_order_task_final_guard();
COMMIT;
