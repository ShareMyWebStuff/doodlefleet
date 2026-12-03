BEGIN;

CREATE TABLE "service_delivered_work" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(160) NOT NULL,
    "completed_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "listing_id" TEXT,
    "task_id" TEXT,
    "recorded_by_id" TEXT NOT NULL,
    "recorded_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_delivered_work_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoices" (
    "id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "merchant_user_id" TEXT NOT NULL,
    "merchant_name" TEXT NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(160) NOT NULL,
    "issue_date" DATE NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "plan_version" INTEGER NOT NULL,
    "agreement_snapshot" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lines" JSONB NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'draft',
    "issued_snapshot" JSONB,
    "issued_fingerprint" VARCHAR(64),
    "total_minor" INTEGER,
    "issued_at" TIMESTAMPTZ(6),
    "issued_by_id" TEXT,
    "issued_by_name" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_by_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "creation_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoice_approvals" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "note" VARCHAR(2000) NOT NULL,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "approver_id" TEXT NOT NULL,
    "approver_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoice_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoice_decisions" (
    "id" UUID NOT NULL,
    "approval_id" UUID NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "request_key" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoice_decisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoice_consumptions" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "work_id" UUID NOT NULL,
    "plan_version" INTEGER NOT NULL,
    "listing_id" TEXT,
    "kind" VARCHAR(24) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "included_quantity" INTEGER NOT NULL,
    "chargeable_quantity" INTEGER NOT NULL,
    "period_key" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoice_consumptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoice_movements" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "merchant_user_id" TEXT NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "reference_key" VARCHAR(160) NOT NULL,
    "occurred_date" DATE NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "divisor" INTEGER NOT NULL,
    "evidence" VARCHAR(2000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoice_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_invoice_events" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "version" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invoice_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "service_delivered_work_date_idx" ON "service_delivered_work"("workspace_id", "engagement_id", "completed_date");

CREATE UNIQUE INDEX "service_delivered_work_scope_key" ON "service_delivered_work"("id", "engagement_id");

CREATE UNIQUE INDEX "service_delivered_work_reference_key" ON "service_delivered_work"("engagement_id", "reference_key");

CREATE UNIQUE INDEX "service_delivered_work_request_key" ON "service_delivered_work"("engagement_id", "request_key");

CREATE INDEX "service_invoices_date_idx" ON "service_invoices"("workspace_id", "status", "issue_date");

CREATE UNIQUE INDEX "service_invoices_scope_key" ON "service_invoices"("id", "engagement_id");

CREATE UNIQUE INDEX "service_invoices_merchant_reference_key" ON "service_invoices"("merchant_user_id", "reference_key");

CREATE UNIQUE INDEX "service_invoices_request_key" ON "service_invoices"("engagement_id", "request_key");

CREATE UNIQUE INDEX "service_invoice_approvals_fingerprint_key" ON "service_invoice_approvals"("invoice_id", "fingerprint");

CREATE UNIQUE INDEX "service_invoice_approvals_request_key" ON "service_invoice_approvals"("engagement_id", "request_key");

CREATE UNIQUE INDEX "service_invoice_decisions_approval_id_key" ON "service_invoice_decisions"("approval_id");

CREATE UNIQUE INDEX "service_invoice_consumptions_work_id_key" ON "service_invoice_consumptions"("work_id");

CREATE INDEX "service_invoice_consumptions_allowance_idx" ON "service_invoice_consumptions"("engagement_id", "plan_version", "listing_id", "kind");

CREATE UNIQUE INDEX "service_invoice_consumptions_work_scope_key" ON "service_invoice_consumptions"("work_id", "engagement_id");

CREATE UNIQUE INDEX "service_invoice_movements_reference_key" ON "service_invoice_movements"("merchant_user_id", "kind", "reference_key");

CREATE UNIQUE INDEX "service_invoice_movements_request_key" ON "service_invoice_movements"("engagement_id", "request_key");

CREATE UNIQUE INDEX "service_invoice_events_request_key" ON "service_invoice_events"("engagement_id", "request_key");

ALTER TABLE "service_delivered_work" ADD CONSTRAINT "service_delivered_work_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_delivered_work" ADD CONSTRAINT "service_delivered_work_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_delivered_work" ADD CONSTRAINT "service_delivered_work_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_delivered_work" ADD CONSTRAINT "service_delivered_work_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_engagement_id_plan_version_fkey" FOREIGN KEY ("engagement_id", "plan_version") REFERENCES "service_plan_versions"("engagement_id", "version") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_approvals" ADD CONSTRAINT "service_invoice_approvals_invoice_id_engagement_id_fkey" FOREIGN KEY ("invoice_id", "engagement_id") REFERENCES "service_invoices"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_decisions" ADD CONSTRAINT "service_invoice_decisions_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "service_invoice_approvals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_consumptions" ADD CONSTRAINT "service_invoice_consumptions_invoice_id_engagement_id_fkey" FOREIGN KEY ("invoice_id", "engagement_id") REFERENCES "service_invoices"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_consumptions" ADD CONSTRAINT "service_invoice_consumptions_work_id_engagement_id_fkey" FOREIGN KEY ("work_id", "engagement_id") REFERENCES "service_delivered_work"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_movements" ADD CONSTRAINT "service_invoice_movements_invoice_id_engagement_id_fkey" FOREIGN KEY ("invoice_id", "engagement_id") REFERENCES "service_invoices"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "service_invoice_events" ADD CONSTRAINT "service_invoice_events_invoice_id_engagement_id_fkey" FOREIGN KEY ("invoice_id", "engagement_id") REFERENCES "service_invoices"("id", "engagement_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX service_delivered_work_task_key ON service_delivered_work(workspace_id,task_id);

-- Source records and terminal commercial evidence are never rewritten.
ALTER TABLE service_delivered_work ADD CONSTRAINT service_delivered_work_values CHECK(kind IN('revision','service','extra') AND quantity>0 AND quantity<=1000000 AND (kind<>'revision' OR listing_id IS NOT NULL));
ALTER TABLE service_invoices ADD CONSTRAINT service_invoices_values CHECK(source IN('peppypress','external') AND status IN('draft','issued') AND revision>0 AND period_end>=period_start AND divisor IN(1,10,100,1000,10000) AND (status='draft' AND issued_snapshot IS NULL AND total_minor IS NULL AND issued_at IS NULL OR status='issued' AND issued_snapshot IS NOT NULL AND total_minor>=0 AND issued_fingerprint ~ '^[a-f0-9]{64}$' AND issued_at IS NOT NULL AND issued_by_id IS NOT NULL));
ALTER TABLE service_invoice_decisions ADD CONSTRAINT service_invoice_decisions_values CHECK(decision IN('approved','changes_requested'));
ALTER TABLE service_invoice_movements ADD CONSTRAINT service_invoice_movements_values CHECK(kind IN('payment','credit') AND amount_minor>0 AND amount_minor<=2000000000);
ALTER TABLE service_invoice_consumptions ADD CONSTRAINT service_invoice_consumptions_values CHECK(quantity>0 AND included_quantity>=0 AND chargeable_quantity>=0 AND included_quantity+chargeable_quantity=quantity);
CREATE UNIQUE INDEX service_invoice_fee_period_key ON service_invoice_consumptions(engagement_id,plan_version,kind,period_key) WHERE kind IN('setup_fee','recurring_fee');
CREATE FUNCTION pp_service_invoice_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Service invoice evidence is immutable; record a new draft decision, payment or credit.' USING ERRCODE='23514';END$$;
CREATE TRIGGER service_delivered_work_immutable BEFORE UPDATE OR DELETE ON service_delivered_work FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE TRIGGER service_invoice_approvals_immutable BEFORE UPDATE OR DELETE ON service_invoice_approvals FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE TRIGGER service_invoice_decisions_immutable BEFORE UPDATE OR DELETE ON service_invoice_decisions FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE TRIGGER service_invoice_consumptions_immutable BEFORE UPDATE OR DELETE ON service_invoice_consumptions FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE TRIGGER service_invoice_movements_immutable BEFORE UPDATE OR DELETE ON service_invoice_movements FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE TRIGGER service_invoice_events_immutable BEFORE UPDATE OR DELETE ON service_invoice_events FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_immutable();
CREATE FUNCTION pp_service_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Service invoices and their balances are retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status='issued' OR ROW(NEW.id,NEW.engagement_id,NEW.workspace_id,NEW.merchant_user_id,NEW.source,NEW.reference,NEW.reference_key,NEW.issue_date,NEW.period_start,NEW.period_end,NEW.currency,NEW.divisor,NEW.plan_version,NEW.agreement_snapshot,NEW.created_by_id,NEW.request_key,NEW.creation_fingerprint,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.engagement_id,OLD.workspace_id,OLD.merchant_user_id,OLD.source,OLD.reference,OLD.reference_key,OLD.issue_date,OLD.period_start,OLD.period_end,OLD.currency,OLD.divisor,OLD.plan_version,OLD.agreement_snapshot,OLD.created_by_id,OLD.request_key,OLD.creation_fingerprint,OLD.created_at) THEN RAISE EXCEPTION 'Invoice identity, accepted agreement and issued snapshot are immutable';END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM service_engagements e JOIN workspaces w ON w.id=e.workspace_id WHERE e.id=NEW.engagement_id AND e.workspace_id=NEW.workspace_id AND e.merchant_user_id=NEW.merchant_user_id AND w.owner_id=NEW.merchant_user_id) THEN RAISE EXCEPTION 'Invoice requires the exact redeemed merchant workspace';END IF;
 IF TG_OP='INSERT' AND NOT EXISTS(SELECT 1 FROM service_plan_versions v JOIN service_plan_decisions d ON d.engagement_id=v.engagement_id AND d.version=v.version WHERE v.engagement_id=NEW.engagement_id AND v.version=NEW.plan_version AND d.decision='accepted' AND d.actor_id=NEW.merchant_user_id) THEN RAISE EXCEPTION 'Invoice requires an accepted merchant service agreement';END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER service_invoice_guard BEFORE INSERT OR UPDATE OR DELETE ON service_invoices FOR EACH ROW EXECUTE FUNCTION pp_service_invoice_guard();
COMMIT;
