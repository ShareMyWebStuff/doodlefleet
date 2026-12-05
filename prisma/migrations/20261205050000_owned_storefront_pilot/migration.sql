-- CreateTable
CREATE TABLE "storefront_pilots" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "responsible_id" TEXT NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 0,
    "agreed_revision_id" UUID,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_pilots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_scope_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "sources" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_scope_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_scope_decisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "revision_id" UUID NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_scope_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_checks" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "findings" VARCHAR(4000) NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "observed_store_url" VARCHAR(2000),
    "observed_checkout_url" VARCHAR(2000),
    "order_id" UUID,
    "duration_ms" INTEGER,
    "commerce" JSONB,
    "failure_stage" VARCHAR(80),
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "checked_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "storefront_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_issues" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "last_observed_at" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "storefront_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_action_authorisations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "target" VARCHAR(2000) NOT NULL,
    "variant_ids" JSONB NOT NULL,
    "quantity" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "spend_limit_minor" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_action_authorisations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_external_actions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "authorisation_id" UUID NOT NULL,
    "reference" VARCHAR(200) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_external_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_handovers" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "evidence_fingerprint" VARCHAR(64) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "storefront_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "subject_id" VARCHAR(200) NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_credentials" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "domain" VARCHAR(253) NOT NULL,
    "token_ciphertext" TEXT,
    "shopify_shop_id" TEXT,
    "proof" JSONB NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "revoked_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "last_successful_at" TIMESTAMPTZ(6),
    "failure_code" VARCHAR(80),
    "next_action" VARCHAR(2000),
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_verifications" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID,
    "kind" VARCHAR(16) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "reference" VARCHAR(200) NOT NULL,
    "proof" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_verified_orders" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pilot_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "shop_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "credential_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "authorisation_id" UUID,
    "origin" VARCHAR(16) NOT NULL,
    "provider_key" VARCHAR(80) NOT NULL,
    "external_order_id" VARCHAR(200) NOT NULL,
    "order_reference" VARCHAR(200) NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "payment_status" VARCHAR(16) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "currency" VARCHAR(3) NOT NULL,
    "subtotal_minor" INTEGER NOT NULL,
    "delivery_minor" INTEGER NOT NULL,
    "tax_minor" INTEGER NOT NULL,
    "discount_minor" INTEGER NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "source" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_verified_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_verified_lines" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "storefront_order_id" UUID NOT NULL,
    "external_line_id" VARCHAR(200) NOT NULL,
    "external_variant_id" VARCHAR(200),
    "variant_id" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "source" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_verified_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_fulfilments" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "storefront_order_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "external_fulfilment_id" VARCHAR(200) NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "stage" VARCHAR(24) NOT NULL,
    "carrier" VARCHAR(100),
    "tracking_reference" VARCHAR(200),
    "dispatched_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "source_updated_at" TIMESTAMPTZ(6) NOT NULL,
    "source" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_fulfilments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefront_confirmations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "storefront_order_id" UUID NOT NULL,
    "reference" VARCHAR(200) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "origin" VARCHAR(24) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "evidence" VARCHAR(4000) NOT NULL,
    "message_hash" VARCHAR(64),
    "source" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storefront_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "storefront_pilots_shop_id_key" ON "storefront_pilots"("shop_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_pilots_agreed_revision_id_key" ON "storefront_pilots"("agreed_revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_pilots_scope_key" ON "storefront_pilots"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_pilots_shop_scope_key" ON "storefront_pilots"("shop_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_scope_revisions_scope_key" ON "storefront_scope_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_scope_revisions_number_key" ON "storefront_scope_revisions"("pilot_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_scope_decisions_revision_id_key" ON "storefront_scope_decisions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_scope_decisions_scope_key" ON "storefront_scope_decisions"("revision_id", "workspace_id");

-- CreateIndex
CREATE INDEX "storefront_checks_latest_idx" ON "storefront_checks"("pilot_id", "revision_id", "kind", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_issues_task_id_key" ON "storefront_issues"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_issues_occurrence_key" ON "storefront_issues"("pilot_id", "revision_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_issues_task_scope_key" ON "storefront_issues"("task_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_action_authorisations_scope_key" ON "storefront_action_authorisations"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_external_actions_reference_key" ON "storefront_external_actions"("pilot_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_handovers_snapshot_key" ON "storefront_handovers"("pilot_id", "revision_id", "kind", "evidence_fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_events_request_key" ON "storefront_events"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_credentials_pilot_id_key" ON "storefront_credentials"("pilot_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_credentials_scope_key" ON "storefront_credentials"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_credentials_pilot_scope_key" ON "storefront_credentials"("pilot_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verifications_scope_key" ON "storefront_verifications"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_order_id_key" ON "storefront_verified_orders"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_verification_id_key" ON "storefront_verified_orders"("verification_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_authorisation_id_key" ON "storefront_verified_orders"("authorisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_scope_key" ON "storefront_verified_orders"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_verification_scope_key" ON "storefront_verified_orders"("verification_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_authorisation_scope_key" ON "storefront_verified_orders"("authorisation_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_order_scope_key" ON "storefront_verified_orders"("order_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_orders_external_key" ON "storefront_verified_orders"("pilot_id", "external_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_verified_lines_external_key" ON "storefront_verified_lines"("storefront_order_id", "external_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_fulfilments_external_key" ON "storefront_fulfilments"("storefront_order_id", "external_fulfilment_id");

-- CreateIndex
CREATE UNIQUE INDEX "storefront_confirmations_reference_key" ON "storefront_confirmations"("storefront_order_id", "reference");

-- AddForeignKey
ALTER TABLE "storefront_pilots" ADD CONSTRAINT "storefront_pilots_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_pilots" ADD CONSTRAINT "storefront_pilots_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_pilots" ADD CONSTRAINT "storefront_pilots_agreed_revision_id_workspace_id_fkey" FOREIGN KEY ("agreed_revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_scope_revisions" ADD CONSTRAINT "storefront_scope_revisions_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_scope_decisions" ADD CONSTRAINT "storefront_scope_decisions_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_checks" ADD CONSTRAINT "storefront_checks_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_checks" ADD CONSTRAINT "storefront_checks_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_issues" ADD CONSTRAINT "storefront_issues_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_issues" ADD CONSTRAINT "storefront_issues_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_issues" ADD CONSTRAINT "storefront_issues_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_action_authorisations" ADD CONSTRAINT "storefront_action_authorisations_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_action_authorisations" ADD CONSTRAINT "storefront_action_authorisations_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_external_actions" ADD CONSTRAINT "storefront_external_actions_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_external_actions" ADD CONSTRAINT "storefront_external_actions_authorisation_id_workspace_id_fkey" FOREIGN KEY ("authorisation_id", "workspace_id") REFERENCES "storefront_action_authorisations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_handovers" ADD CONSTRAINT "storefront_handovers_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_handovers" ADD CONSTRAINT "storefront_handovers_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_events" ADD CONSTRAINT "storefront_events_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_credentials" ADD CONSTRAINT "storefront_credentials_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verifications" ADD CONSTRAINT "storefront_verifications_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_pilot_id_workspace_id_fkey" FOREIGN KEY ("pilot_id", "workspace_id") REFERENCES "storefront_pilots"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "storefront_scope_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_credential_id_workspace_id_fkey" FOREIGN KEY ("credential_id", "workspace_id") REFERENCES "storefront_credentials"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_verification_id_workspace_id_fkey" FOREIGN KEY ("verification_id", "workspace_id") REFERENCES "storefront_verifications"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_authorisation_id_workspace_id_fkey" FOREIGN KEY ("authorisation_id", "workspace_id") REFERENCES "storefront_action_authorisations"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_orders" ADD CONSTRAINT "storefront_verified_orders_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_lines" ADD CONSTRAINT "storefront_verified_lines_storefront_order_id_workspace_id_fkey" FOREIGN KEY ("storefront_order_id", "workspace_id") REFERENCES "storefront_verified_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_verified_lines" ADD CONSTRAINT "storefront_verified_lines_variant_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "workspace_id") REFERENCES "product_variants"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_fulfilments" ADD CONSTRAINT "storefront_fulfilments_storefront_order_id_workspace_id_fkey" FOREIGN KEY ("storefront_order_id", "workspace_id") REFERENCES "storefront_verified_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_fulfilments" ADD CONSTRAINT "storefront_fulfilments_verification_id_workspace_id_fkey" FOREIGN KEY ("verification_id", "workspace_id") REFERENCES "storefront_verifications"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "storefront_confirmations" ADD CONSTRAINT "storefront_confirmations_storefront_order_id_workspace_id_fkey" FOREIGN KEY ("storefront_order_id", "workspace_id") REFERENCES "storefront_verified_orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- PP059: immutable merchant scope, bounded source evidence and fresh access.
CREATE FUNCTION pp059_now() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('peppypress.storefront_now',true),'' )::timestamptz,clock_timestamp()) $$;
CREATE FUNCTION pp059_authorised(w text,p uuid,owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspaces ws JOIN "user" u ON u.id=current_setting('peppypress.storefront_actor',true)
 WHERE ws.id=w AND w=current_setting('peppypress.storefront_workspace',true) AND u."emailVerified" AND NOT COALESCE(u.banned,false)
 AND (u.id=ws.owner_id AND u.role='seller' OR NOT owner_only AND u.role IN('seller','admin') AND EXISTS(
 SELECT 1 FROM storefront_pilots sp JOIN workspace_memberships m ON m.workspace_id=sp.workspace_id AND m.user_id=u.id AND m.role='operator'
 WHERE sp.id=p AND sp.workspace_id=w AND sp.responsible_id=u.id)))
$$;
CREATE FUNCTION pp059_retained() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Storefront decisions and exact source history are retained'; END $$;
CREATE FUNCTION pp059_pilot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Storefront pilots remain available for history'; END IF;
 IF NOT pp059_authorised(NEW.workspace_id,NEW.id,TG_OP='INSERT' OR (TG_OP='UPDATE' AND NEW.responsible_id IS DISTINCT FROM OLD.responsible_id))
 OR NOT EXISTS(SELECT 1 FROM "user" u JOIN workspaces w ON w.id=NEW.workspace_id WHERE u.id=NEW.responsible_id AND u."emailVerified" AND NOT COALESCE(u.banned,false)
 AND (u.id=w.owner_id AND u.role='seller' OR u.role IN('seller','admin') AND EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=u.id AND m.role='operator')))
 THEN RAISE EXCEPTION 'A current owner assignment and exact current pilot authority are required'; END IF;
 IF TG_OP='INSERT' AND (NEW.current_revision<>0 OR NEW.agreed_revision_id IS NOT NULL OR NEW.creator_id<>current_setting('peppypress.storefront_actor',true)) THEN RAISE EXCEPTION 'New pilots begin without an agreement'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.shop_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.shop_id,OLD.creator_id,OLD.creator_name,OLD.created_at)
   OR NEW.current_revision NOT IN(OLD.current_revision,OLD.current_revision+1) THEN RAISE EXCEPTION 'Pilot identity and scope revisions are stable'; END IF;
  IF NEW.current_revision<>OLD.current_revision AND NOT EXISTS(SELECT 1 FROM storefront_scope_revisions r WHERE r.pilot_id=NEW.id AND r.workspace_id=NEW.workspace_id AND r.number=NEW.current_revision) THEN RAISE EXCEPTION 'Persist the exact scope before advancing it'; END IF;
  IF NEW.agreed_revision_id IS DISTINCT FROM OLD.agreed_revision_id AND (NOT pp059_authorised(NEW.workspace_id,NEW.id,true) OR NOT EXISTS(SELECT 1 FROM storefront_scope_revisions r JOIN storefront_scope_decisions d ON d.revision_id=r.id AND d.workspace_id=r.workspace_id JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=NEW.agreed_revision_id AND r.pilot_id=NEW.id AND r.number=NEW.current_revision AND d.decision='agreed' AND d.actor_id=w.owner_id)) THEN RAISE EXCEPTION 'Only the merchant owner can make the exact agreed scope effective'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER storefront_pilot_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_pilots FOR EACH ROW EXECUTE FUNCTION pp059_pilot_guard();
CREATE FUNCTION pp059_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p storefront_pilots; r storefront_scope_revisions; v storefront_verifications; j jsonb; pid uuid; wid text; owner_only boolean;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Storefront source records are retained'; END IF;
 j=to_jsonb(NEW); wid=j->>'workspace_id'; pid=(j->>'pilot_id')::uuid;
 IF TG_TABLE_NAME='storefront_scope_decisions' THEN SELECT * INTO r FROM storefront_scope_revisions WHERE id=NEW.revision_id AND workspace_id=wid; pid=r.pilot_id; END IF;
 SELECT * INTO p FROM storefront_pilots WHERE id=pid AND workspace_id=wid;
 owner_only=TG_TABLE_NAME IN('storefront_scope_decisions','storefront_action_authorisations','storefront_handovers');
 IF p.id IS NULL OR NOT pp059_authorised(wid,pid,owner_only) OR j->>'actor_id' IS DISTINCT FROM current_setting('peppypress.storefront_actor',true) THEN RAISE EXCEPTION 'Current exact storefront actor authority is required'; END IF;
 IF j ? 'revision_id' AND j->>'revision_id' IS NOT NULL THEN SELECT * INTO r FROM storefront_scope_revisions WHERE id=(j->>'revision_id')::uuid AND workspace_id=wid AND pilot_id=pid; IF r.id IS NULL THEN RAISE EXCEPTION 'The record belongs to one exact pilot scope'; END IF; END IF;
 IF TG_TABLE_NAME='storefront_scope_revisions' THEN
  IF NEW.number<>p.current_revision+1 OR jsonb_typeof(NEW.content)<>'object' OR jsonb_typeof(NEW.sources)<>'array' THEN RAISE EXCEPTION 'Save the next exact scope with its catalogue facts'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(NEW.content->'variantIds') x(id) WHERE NOT EXISTS(SELECT 1 FROM product_variants pv JOIN products pr ON pr.id=pv.product_id AND pr.workspace_id=pv.workspace_id WHERE pv.id::text=x.id AND pv.workspace_id=wid AND pv.status<>'archived' AND pv.retired_at IS NULL AND pr.type='physical' AND pr.status='active' AND pr.retired_at IS NULL)) THEN RAISE EXCEPTION 'Only active physical variants from this workspace may enter a new scope'; END IF;
 ELSIF TG_TABLE_NAME='storefront_scope_decisions' THEN
  IF NEW.decision NOT IN('agreed','changes_requested') OR r.number<>p.current_revision OR NEW.reason='' THEN RAISE EXCEPTION 'Decide the exact current scope with a recorded merchant reason'; END IF;
 ELSIF TG_TABLE_NAME='storefront_checks' THEN
  IF NEW.kind NOT IN('domain','collections','theme','checkout','order_email','desktop','mobile','seo','analytics','consent','ownership','transfer','payment','fulfilment') OR NEW.status NOT IN('passed','failed','not_applicable') OR NEW.checked_at>pp059_now() OR NEW.duration_ms IS NOT NULL AND NEW.duration_ms<=0 OR NEW.status='failed' AND NEW.next_action='' THEN RAISE EXCEPTION 'Record a supported dated storefront check and next action'; END IF;
  IF NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storefront_verified_orders o WHERE o.id=NEW.order_id AND o.pilot_id=pid AND o.workspace_id=wid AND o.revision_id=r.id) THEN RAISE EXCEPTION 'A device check may reference only this exact scope order'; END IF;
  IF NEW.status='passed' AND NEW.kind IN('desktop','mobile') AND (NEW.order_id IS NULL OR NEW.duration_ms IS NULL OR NEW.commerce IS NULL) THEN RAISE EXCEPTION 'Passing device evidence needs its paid order, price observations and measured duration'; END IF;
 ELSIF TG_TABLE_NAME='storefront_action_authorisations' THEN
  IF NEW.revision_id IS DISTINCT FROM p.agreed_revision_id OR NEW.kind NOT IN('live_purchase','domain_change','ownership_transfer','payment_activation') OR NEW.quantity<0 OR NEW.spend_limit_minor<0 OR NEW.expires_at<=pp059_now() OR NEW.evidence='' THEN RAISE EXCEPTION 'External actions require exact separate current owner authority'; END IF;
 ELSIF TG_TABLE_NAME='storefront_external_actions' THEN
  IF NEW.outcome NOT IN('confirmed','failed','unknown') OR NEW.occurred_at>pp059_now() OR NOT EXISTS(SELECT 1 FROM storefront_action_authorisations a WHERE a.id=NEW.authorisation_id AND a.workspace_id=wid AND a.pilot_id=pid AND a.revision_id=p.agreed_revision_id AND NEW.occurred_at BETWEEN a.created_at AND a.expires_at) THEN RAISE EXCEPTION 'An external outcome retains its exact authorised action'; END IF;
 ELSIF TG_TABLE_NAME='storefront_handovers' THEN
  IF NEW.revision_id IS DISTINCT FROM p.agreed_revision_id OR NEW.kind NOT IN('rehearsal','live') OR NEW.accepted_at>pp059_now() OR NEW.evidence='' THEN RAISE EXCEPTION 'Merchant acceptance is bound to one exact agreed handover'; END IF;
 ELSIF TG_TABLE_NAME='storefront_events' THEN
  IF NEW.outcome NOT IN('confirmed','failed','held','unknown','requested') OR jsonb_typeof(NEW.details)<>'object' THEN RAISE EXCEPTION 'Record safe source outcomes separately from requested actions'; END IF;
 ELSIF TG_TABLE_NAME='storefront_verifications' THEN
  IF NEW.kind NOT IN('shop','order') OR NEW.status NOT IN('verified','not_paid','missing','failed') OR NEW.origin NOT IN('fixture','development','test','live','unknown') OR jsonb_typeof(NEW.proof)<>'object' THEN RAISE EXCEPTION 'Only normalized read-only provider proof is retained'; END IF;
 END IF; RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['storefront_scope_revisions','storefront_scope_decisions','storefront_checks','storefront_action_authorisations','storefront_external_actions','storefront_handovers','storefront_events','storefront_verifications'] LOOP
 EXECUTE format('CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION pp059_source_guard()',t||'_source_guard',t);
 EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION pp059_retained()',t||'_retained',t);
END LOOP; END $$;
CREATE FUNCTION pp059_issue_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' OR NOT pp059_authorised(NEW.workspace_id,NEW.pilot_id) OR NEW.status NOT IN('open','resolved') OR NOT EXISTS(SELECT 1 FROM storefront_scope_revisions r WHERE r.id=NEW.revision_id AND r.workspace_id=NEW.workspace_id AND r.pilot_id=NEW.pilot_id) OR NOT EXISTS(SELECT 1 FROM workspace_tasks t WHERE t.id=NEW.task_id AND t.workspace_id=NEW.workspace_id AND t.kind='storefront_pilot' AND t.listing_id IS NULL) THEN RAISE EXCEPTION 'Storefront issues use only the exact scoped source workflow'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.revision_id,NEW.key,NEW.task_id,NEW.opened_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.revision_id,OLD.key,OLD.task_id,OLD.opened_at) THEN RAISE EXCEPTION 'Issue identity and its work item are stable'; END IF; RETURN NEW; END $$;
CREATE TRIGGER storefront_issue_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_issues FOR EACH ROW EXECUTE FUNCTION pp059_issue_guard();
CREATE FUNCTION pp059_credential_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' OR NOT pp059_authorised(NEW.workspace_id,NEW.pilot_id,TG_OP='INSERT' OR TG_OP='UPDATE' AND (NEW.token_ciphertext IS DISTINCT FROM OLD.token_ciphertext OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.domain IS DISTINCT FROM OLD.domain)) THEN RAISE EXCEPTION 'Only the merchant owner connects or revokes an exact read-only storefront credential'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.creator_id,OLD.creator_name,OLD.created_at) OR OLD.shopify_shop_id IS NOT NULL AND NEW.shopify_shop_id IS DISTINCT FROM OLD.shopify_shop_id OR NEW.generation<OLD.generation OR OLD.last_successful_at IS NOT NULL AND (NEW.last_successful_at IS NULL OR NEW.last_successful_at<OLD.last_successful_at)) THEN RAISE EXCEPTION 'Connection checks preserve the original verified shop and last success'; END IF;
 IF NEW.revoked_at IS NOT NULL AND NEW.token_ciphertext IS NOT NULL THEN RAISE EXCEPTION 'Revoked storefront credentials retain no usable token'; END IF; RETURN NEW; END $$;
CREATE TRIGGER storefront_credential_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_credentials FOR EACH ROW EXECUTE FUNCTION pp059_credential_guard();
CREATE FUNCTION pp059_native_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v storefront_verifications; p storefront_pilots;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Verified storefront purchases are retained'; END IF;
 SELECT * INTO p FROM storefront_pilots WHERE id=NEW.pilot_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO v FROM storefront_verifications WHERE id::text=current_setting('peppypress.storefront_verification',true) AND pilot_id=NEW.pilot_id AND workspace_id=NEW.workspace_id AND kind='order' AND (status='verified' OR TG_OP='UPDATE' AND status='not_paid');
 IF p.id IS NULL OR v.id IS NULL OR NOT pp059_authorised(NEW.workspace_id,NEW.pilot_id) OR v.origin<>NEW.origin OR v.revision_id<>NEW.revision_id OR v.proof->>'externalOrderId' IS DISTINCT FROM NEW.external_order_id OR v.proof->>'origin' IS DISTINCT FROM NEW.origin OR v.proof->>'currency' IS DISTINCT FROM NEW.currency OR (v.proof->>'totalMinor')::integer IS DISTINCT FROM NEW.total_minor OR (TG_OP='INSERT' AND v.proof->>'paid'<>'true') OR (NEW.payment_status='paid' AND v.proof->>'paid'<>'true') OR NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=NEW.order_id AND o.workspace_id=NEW.workspace_id AND o.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'A storefront order retains the exact authenticated provider-read evidence and generic shop order'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.pilot_id,NEW.revision_id,NEW.shop_id,NEW.order_id,NEW.credential_id,NEW.verification_id,NEW.authorisation_id,NEW.origin,NEW.provider_key,NEW.external_order_id,NEW.order_reference,NEW.purchase_at,NEW.currency,NEW.subtotal_minor,NEW.delivery_minor,NEW.tax_minor,NEW.discount_minor,NEW.total_minor,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.pilot_id,OLD.revision_id,OLD.shop_id,OLD.order_id,OLD.credential_id,OLD.verification_id,OLD.authorisation_id,OLD.origin,OLD.provider_key,OLD.external_order_id,OLD.order_reference,OLD.purchase_at,OLD.currency,OLD.subtotal_minor,OLD.delivery_minor,OLD.tax_minor,OLD.discount_minor,OLD.total_minor,OLD.created_at) OR NEW.source_updated_at<OLD.source_updated_at OR OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at) THEN RAISE EXCEPTION 'Later polls cannot rewrite purchase identity or reopen cancellation'; END IF;
 IF NEW.origin='live' AND NEW.authorisation_id IS NULL THEN RAISE EXCEPTION 'A live purchase requires its separately recorded single-use merchant authority'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER storefront_native_order_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_verified_orders FOR EACH ROW EXECUTE FUNCTION pp059_native_order_guard();
CREATE FUNCTION pp059_native_child_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o storefront_verified_orders; j jsonb; v storefront_verifications;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Native purchased lines and fulfilment facts are retained'; END IF; j=to_jsonb(NEW);
 SELECT * INTO o FROM storefront_verified_orders WHERE id=(j->>'storefront_order_id')::uuid AND workspace_id=j->>'workspace_id';
 IF o.id IS NULL OR NOT pp059_authorised(o.workspace_id,o.pilot_id) THEN RAISE EXCEPTION 'Current exact native storefront order authority required'; END IF;
 IF TG_TABLE_NAME='storefront_verified_lines' THEN
  SELECT * INTO v FROM storefront_verifications WHERE id::text=current_setting('peppypress.storefront_verification',true) AND workspace_id=NEW.workspace_id AND pilot_id=o.pilot_id AND kind='order' AND status='verified';
  IF TG_OP<>'INSERT' OR NEW.quantity<1 OR NEW.unit_price_minor<0 OR NOT EXISTS(SELECT 1 FROM product_variants pv WHERE pv.id=NEW.variant_id AND pv.workspace_id=NEW.workspace_id AND pv.sku=NEW.sku) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v.proof->'lines') l WHERE l->>'externalLineId'=NEW.external_line_id AND l->>'sku'=NEW.sku AND (l->>'quantity')::integer=NEW.quantity AND (l->>'unitPriceMinor')::integer=NEW.unit_price_minor AND l->>'currency'=NEW.currency) THEN RAISE EXCEPTION 'Purchased SKU, quantities and prices are immutable'; END IF;
 ELSIF TG_TABLE_NAME='storefront_fulfilments' THEN
  SELECT * INTO v FROM storefront_verifications WHERE id=NEW.verification_id AND workspace_id=NEW.workspace_id AND pilot_id=o.pilot_id AND kind='order' AND status='verified';
  IF v.id IS NULL OR NEW.origin<>o.origin OR NEW.stage NOT IN('in_production','label_created','dispatched','delivered') OR NEW.stage IN('dispatched','delivered') AND (NEW.dispatched_at IS NULL OR NEW.carrier IS NULL OR NEW.tracking_reference IS NULL) OR NEW.stage='delivered' AND NEW.delivered_at IS NULL THEN RAISE EXCEPTION 'Payment or label creation alone does not establish dispatch or delivery'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.storefront_order_id,NEW.external_fulfilment_id,NEW.origin,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.storefront_order_id,OLD.external_fulfilment_id,OLD.origin,OLD.created_at) OR NEW.source_updated_at<OLD.source_updated_at OR OLD.dispatched_at IS NOT NULL AND NEW.dispatched_at IS DISTINCT FROM OLD.dispatched_at OR OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at) THEN RAISE EXCEPTION 'Fulfilment polls retain confirmed facts and exact parcel identity'; END IF;
 ELSE
  IF TG_OP<>'INSERT' OR NEW.origin NOT IN('local_capture','operator_reported') OR NEW.status NOT IN('recorded','failed') OR NEW.actor_id<>current_setting('peppypress.storefront_actor',true) OR NEW.status='recorded' AND NEW.confirmed_at IS NULL OR NEW.origin='local_capture' AND NEW.message_hash IS NULL THEN RAISE EXCEPTION 'Confirmation evidence records its real capture or operator attestation separately'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER storefront_verified_line_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_verified_lines FOR EACH ROW EXECUTE FUNCTION pp059_native_child_guard();
CREATE TRIGGER storefront_fulfilment_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_fulfilments FOR EACH ROW EXECUTE FUNCTION pp059_native_child_guard();
CREATE TRIGGER storefront_confirmation_guard BEFORE INSERT OR UPDATE OR DELETE ON storefront_confirmations FOR EACH ROW EXECUTE FUNCTION pp059_native_child_guard();

-- Scoped work items share PP004 history but cannot be completed as approval.
DO $$ DECLARE prior text; BEGIN
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_source_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR (kind=''storefront_pilot'' AND checklist_source_id=''16.03''))';
 SELECT pg_get_constraintdef(oid) INTO prior FROM pg_constraint WHERE conname='workspace_tasks_related_record_check' AND conrelid='workspace_tasks'::regclass;
 EXECUTE 'ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check';
 EXECUTE 'ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (('||substring(prior from 8 for length(prior)-8)||') OR kind=''storefront_pilot'')';
END $$;

