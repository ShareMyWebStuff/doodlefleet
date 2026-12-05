-- CreateTable
CREATE TABLE "supplier_fallback_assessments" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_assessment_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "assessment_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_assessment_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_capability_checks" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "revision_id" UUID NOT NULL,
    "capability" VARCHAR(200) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_capability_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_plans" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "variant_id" UUID NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_plan_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "plan_id" UUID NOT NULL,
    "assessment_revision_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "print_approval_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_plan_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_terms_acceptances" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "revision_id" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_terms_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_approvals" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "revision_id" UUID NOT NULL,
    "terms_acceptance_id" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_trials" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "plan_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_trials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_disruptions" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "variant_ids" JSONB NOT NULL,
    "markets" JSONB NOT NULL,
    "reason" VARCHAR(4000) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "next_action" VARCHAR(2000) NOT NULL,
    "checks" JSONB NOT NULL,
    "trial_failure_action" VARCHAR(2000) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_reason" VARCHAR(4000),
    "resolved_by_id" TEXT,
    "resolved_by_name" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_disruptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_routes" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "revision_id" UUID NOT NULL,
    "approval_id" UUID NOT NULL,
    "disruption_id" UUID NOT NULL,
    "original_intent_id" UUID,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_original_outcomes" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "intent_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "outcome" VARCHAR(32) NOT NULL,
    "external_reference" VARCHAR(80) NOT NULL,
    "reference" VARCHAR(500) NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_original_outcomes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_fallback_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "subject_id" VARCHAR(200) NOT NULL,
    "request_key" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_fallback_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_assessments_scope_key" ON "supplier_fallback_assessments"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_assessment_revisions_scope_key" ON "supplier_fallback_assessment_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_assessment_revisions_number_key" ON "supplier_fallback_assessment_revisions"("assessment_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_plans_scope_key" ON "supplier_fallback_plans"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_plan_revisions_scope_key" ON "supplier_fallback_plan_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_plan_revisions_number_key" ON "supplier_fallback_plan_revisions"("plan_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_terms_acceptances_revision_id_key" ON "supplier_fallback_terms_acceptances"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_terms_acceptances_scope_key" ON "supplier_fallback_terms_acceptances"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_terms_acceptances_revision_key" ON "supplier_fallback_terms_acceptances"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_approvals_revision_id_key" ON "supplier_fallback_approvals"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_approvals_scope_key" ON "supplier_fallback_approvals"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_approvals_revision_key" ON "supplier_fallback_approvals"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_disruptions_scope_key" ON "supplier_fallback_disruptions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_routes_revision_key" ON "supplier_fallback_routes"("line_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_routes_scope_key" ON "supplier_fallback_routes"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_original_outcomes_reference_key" ON "supplier_fallback_original_outcomes"("intent_id", "line_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_fallback_events_request_key" ON "supplier_fallback_events"("workspace_id", "request_key");

-- AddForeignKey
ALTER TABLE "supplier_fallback_assessments" ADD CONSTRAINT "supplier_fallback_assessments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_assessment_revisions" ADD CONSTRAINT "supplier_fallback_assessment_revisions_assessment_id_works_fkey" FOREIGN KEY ("assessment_id", "workspace_id") REFERENCES "supplier_fallback_assessments"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_capability_checks" ADD CONSTRAINT "supplier_fallback_capability_checks_revision_id_workspace__fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "supplier_fallback_assessment_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plans" ADD CONSTRAINT "supplier_fallback_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plans" ADD CONSTRAINT "supplier_fallback_plans_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plans" ADD CONSTRAINT "supplier_fallback_plans_variant_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "workspace_id") REFERENCES "product_variants"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plan_revisions" ADD CONSTRAINT "supplier_fallback_plan_revisions_plan_id_workspace_id_fkey" FOREIGN KEY ("plan_id", "workspace_id") REFERENCES "supplier_fallback_plans"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plan_revisions" ADD CONSTRAINT "supplier_fallback_plan_revisions_assessment_revision_id_wo_fkey" FOREIGN KEY ("assessment_revision_id", "workspace_id") REFERENCES "supplier_fallback_assessment_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plan_revisions" ADD CONSTRAINT "supplier_fallback_plan_revisions_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_plan_revisions" ADD CONSTRAINT "supplier_fallback_plan_revisions_print_approval_id_workspa_fkey" FOREIGN KEY ("print_approval_id", "workspace_id") REFERENCES "print_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_terms_acceptances" ADD CONSTRAINT "supplier_fallback_terms_acceptances_revision_id_workspace__fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "supplier_fallback_plan_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_approvals" ADD CONSTRAINT "supplier_fallback_approvals_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "supplier_fallback_plan_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_approvals" ADD CONSTRAINT "supplier_fallback_approvals_terms_acceptance_id_workspace__fkey" FOREIGN KEY ("terms_acceptance_id", "workspace_id") REFERENCES "supplier_fallback_terms_acceptances"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_trials" ADD CONSTRAINT "supplier_fallback_trials_plan_id_workspace_id_fkey" FOREIGN KEY ("plan_id", "workspace_id") REFERENCES "supplier_fallback_plans"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_trials" ADD CONSTRAINT "supplier_fallback_trials_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "supplier_fallback_plan_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_disruptions" ADD CONSTRAINT "supplier_fallback_disruptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_disruptions" ADD CONSTRAINT "supplier_fallback_disruptions_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "supplier_fallback_plan_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_approval_id_workspace_id_fkey" FOREIGN KEY ("approval_id", "workspace_id") REFERENCES "supplier_fallback_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_disruption_id_workspace_id_fkey" FOREIGN KEY ("disruption_id", "workspace_id") REFERENCES "supplier_fallback_disruptions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_routes" ADD CONSTRAINT "supplier_fallback_routes_original_intent_id_workspace_id_fkey" FOREIGN KEY ("original_intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_original_outcomes" ADD CONSTRAINT "supplier_fallback_original_outcomes_order_id_workspace_id_fkey" FOREIGN KEY ("order_id", "workspace_id") REFERENCES "orders"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_original_outcomes" ADD CONSTRAINT "supplier_fallback_original_outcomes_intent_id_workspace_id_fkey" FOREIGN KEY ("intent_id", "workspace_id") REFERENCES "supplier_submission_intents"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_fallback_original_outcomes" ADD CONSTRAINT "supplier_fallback_original_outcomes_line_id_workspace_id_fkey" FOREIGN KEY ("line_id", "workspace_id") REFERENCES "etsy_order_transactions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- PP060 never changes a PP021 primary mapping or an irreversible PP034 intent.
CREATE FUNCTION pp060_time() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('peppypress.fallback_now',true),'')::timestamptz,clock_timestamp()) $$;
CREATE FUNCTION pp060_authorised(wid text,sid text DEFAULT NULL,owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=current_setting('peppypress.fallback_actor',true)
 WHERE w.id=wid AND wid=current_setting('peppypress.fallback_workspace',true) AND u."emailVerified" AND NOT COALESCE(u.banned,false)
 AND (u.id=w.owner_id AND u.role='seller' OR NOT owner_only AND u.role IN('seller','admin') AND EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=wid AND m.user_id=u.id AND m.role='operator')
 AND (sid IS NULL OR EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.workspace_id=wid AND g.shop_id=sid AND g.user_id=u.id AND g.action='submit_orders' AND g.revoked_at IS NULL AND g.expires_at>pp060_time()))))
$$;
CREATE FUNCTION pp060_primary_line_excluded(wid text,oid text,lid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM supplier_fallback_routes r WHERE r.workspace_id=wid AND r.order_id=oid AND r.line_id=lid)
$$;
CREATE FUNCTION pp060_retained() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Fallback assessments, trials, merchant decisions and route history are retained'; END $$;
CREATE FUNCTION pp060_entity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid text;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Fallback source identity is retained'; END IF;
 sid=to_jsonb(NEW)->>'shop_id';
 IF NOT pp060_authorised(NEW.workspace_id,sid) THEN RAISE EXCEPTION 'Current exact workspace and shop fallback authority required'; END IF;
 IF TG_OP='INSERT' AND (NEW.current_revision<>1 OR NEW.creator_id IS DISTINCT FROM current_setting('peppypress.fallback_actor',true)) THEN RAISE EXCEPTION 'A new fallback source starts with its authenticated first revision'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.workspace_id,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.creator_id,OLD.creator_name,OLD.created_at) OR NEW.current_revision<>OLD.current_revision+1) THEN RAISE EXCEPTION 'Fallback source identity is stable and revision numbers advance once'; END IF;
 IF TG_TABLE_NAME='supplier_fallback_plans' THEN
  IF TG_OP='UPDATE' AND (NEW.shop_id,NEW.variant_id,NEW.market) IS DISTINCT FROM (OLD.shop_id,OLD.variant_id,OLD.market) THEN RAISE EXCEPTION 'A fallback plan belongs to one exact shop, SKU and destination'; END IF;
  IF NOT EXISTS(SELECT 1 FROM product_variants v JOIN products p ON p.id=v.product_id AND p.workspace_id=v.workspace_id WHERE v.id=NEW.variant_id AND v.workspace_id=NEW.workspace_id AND v.status<>'archived' AND v.retired_at IS NULL AND p.type='physical' AND p.status='active' AND p.retired_at IS NULL) THEN RAISE EXCEPTION 'New fallback plans use only active workspace physical variants'; END IF;
 ELSIF NEW.kind NOT IN('supplier','sales_channel') OR TG_OP='UPDATE' AND NEW.kind<>OLD.kind THEN RAISE EXCEPTION 'Supplier and sales-channel assessment kinds are distinct and stable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_fallback_assessment_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fallback_assessments FOR EACH ROW EXECUTE FUNCTION pp060_entity_guard();
CREATE TRIGGER supplier_fallback_plan_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fallback_plans FOR EACH ROW EXECUTE FUNCTION pp060_entity_guard();
CREATE FUNCTION pp060_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j jsonb; wid text; sid text; p supplier_fallback_plans; r supplier_fallback_plan_revisions; a supplier_fallback_assessments; ar supplier_fallback_assessment_revisions; t supplier_fallback_terms_acceptances; owner_only boolean; sample jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Fallback evidence and decisions are append only'; END IF;
 j=to_jsonb(NEW); wid=j->>'workspace_id';
 IF TG_TABLE_NAME='supplier_fallback_plan_revisions' THEN SELECT * INTO p FROM supplier_fallback_plans WHERE id=NEW.plan_id AND workspace_id=wid; sid=p.shop_id;
 ELSIF TG_TABLE_NAME IN('supplier_fallback_terms_acceptances','supplier_fallback_approvals','supplier_fallback_trials') THEN SELECT * INTO r FROM supplier_fallback_plan_revisions WHERE id=NEW.revision_id AND workspace_id=wid; SELECT * INTO p FROM supplier_fallback_plans WHERE id=r.plan_id AND workspace_id=wid; sid=p.shop_id; END IF;
 owner_only=TG_TABLE_NAME IN('supplier_fallback_capability_checks','supplier_fallback_terms_acceptances','supplier_fallback_approvals');
 IF NOT pp060_authorised(wid,sid,owner_only) OR j->>'actor_id' IS DISTINCT FROM current_setting('peppypress.fallback_actor',true) THEN RAISE EXCEPTION 'Authenticated current merchant authority required for this exact fallback evidence'; END IF;
 IF TG_TABLE_NAME='supplier_fallback_assessment_revisions' THEN
  SELECT * INTO a FROM supplier_fallback_assessments WHERE id=NEW.assessment_id AND workspace_id=wid;
  IF a.id IS NULL OR NEW.number NOT IN(a.current_revision,a.current_revision+1) OR jsonb_typeof(NEW.content)<>'object' OR NEW.fingerprint!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Save the exact next assessment version'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(NEW.content->'variantIds') selected_variant(value) WHERE NOT EXISTS(SELECT 1 FROM product_variants v JOIN products catalogue_product ON catalogue_product.id=v.product_id AND catalogue_product.workspace_id=v.workspace_id WHERE v.id::text=selected_variant.value AND v.workspace_id=wid AND v.status<>'archived' AND v.retired_at IS NULL AND catalogue_product.status='active' AND catalogue_product.retired_at IS NULL AND (a.kind='sales_channel' OR catalogue_product.type='physical'))) THEN RAISE EXCEPTION 'Assessment range stays in its workspace'; END IF;
 ELSIF TG_TABLE_NAME='supplier_fallback_capability_checks' THEN
  SELECT * INTO ar FROM supplier_fallback_assessment_revisions WHERE id=NEW.revision_id AND workspace_id=wid;
  IF ar.id IS NULL OR NEW.status NOT IN('passed','failed') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(ar.content->'capabilities') c WHERE c->>'name'=NEW.capability) THEN RAISE EXCEPTION 'Verify one stated capability of an exact assessment version'; END IF;
 ELSIF TG_TABLE_NAME='supplier_fallback_plan_revisions' THEN
  SELECT * INTO ar FROM supplier_fallback_assessment_revisions WHERE id=NEW.assessment_revision_id AND workspace_id=wid; SELECT * INTO a FROM supplier_fallback_assessments WHERE id=ar.assessment_id AND workspace_id=wid;
  IF p.id IS NULL OR a.kind IS DISTINCT FROM 'supplier' OR NEW.number NOT IN(p.current_revision,p.current_revision+1) OR NEW.snapshot->>'variantId' IS DISTINCT FROM p.variant_id::text OR NEW.snapshot->>'market' IS DISTINCT FROM p.market OR NEW.snapshot->>'optionId' IS DISTINCT FROM NEW.option_id::text OR NEW.snapshot->>'printApprovalId' IS DISTINCT FROM NEW.print_approval_id::text OR (NEW.content->>'maxQuantity')::integer<1 THEN RAISE EXCEPTION 'Fallback plans pin an exact supplier assessment, variant, market and approved file'; END IF;
 ELSIF TG_TABLE_NAME='supplier_fallback_terms_acceptances' THEN
  IF r.id IS NULL OR r.number<>p.current_revision OR NEW.snapshot->>'revisionId'<>r.id::text OR NEW.snapshot->>'fingerprint'<>r.fingerprint OR NEW.reason='' THEN RAISE EXCEPTION 'Commercial terms acceptance binds one exact current plan'; END IF;
 ELSIF TG_TABLE_NAME='supplier_fallback_approvals' THEN
  SELECT * INTO t FROM supplier_fallback_terms_acceptances WHERE id=NEW.terms_acceptance_id AND revision_id=r.id AND workspace_id=wid;
  sample=NEW.snapshot->'candidate'->'sample';
  IF r.id IS NULL OR r.number<>p.current_revision OR t.id IS NULL OR NEW.snapshot->>'revisionId'<>r.id::text OR NEW.snapshot->>'revisionFingerprint'<>r.fingerprint OR NEW.snapshot->>'termsAcceptanceId'<>t.id::text OR NEW.reason='' OR sample IS NULL OR sample='null'::jsonb THEN RAISE EXCEPTION 'Exact owner routing approval requires separate accepted terms and sample quality proof'; END IF;
  IF NOT EXISTS(SELECT 1 FROM supplier_samples s JOIN supplier_inspections i ON i.sample_id=s.id AND i.option_id=s.option_id AND i.workspace_id=s.workspace_id JOIN approval_requests q ON q.supplier_inspection_id=i.id AND q.supplier_sample_id=s.id AND q.workspace_id=s.workspace_id WHERE s.id::text=sample->>'id' AND i.id::text=sample->>'inspectionId' AND q.id=sample->>'qualityApprovalId' AND s.workspace_id=wid AND s.option_id=r.option_id AND s.variant_id=p.variant_id AND s.market=p.market AND s.print_approval_id=r.print_approval_id AND i.overall_pass AND q.subject_kind='supplier_quality' AND q.status='approved') THEN RAISE EXCEPTION 'Spend approval or another variant sample cannot clear fallback quality'; END IF;
  IF EXISTS(SELECT 1 FROM supplier_options o WHERE o.id=r.option_id AND o.workspace_id=wid AND o.withdrawn_at IS NOT NULL) OR (SELECT outcome FROM supplier_fallback_trials WHERE revision_id=r.id AND workspace_id=wid ORDER BY sequence DESC LIMIT 1)='failed' THEN RAISE EXCEPTION 'A withdrawn option or failed trial cannot receive routing approval'; END IF;
 ELSIF TG_TABLE_NAME='supplier_fallback_trials' THEN
  IF r.id IS NULL OR NEW.plan_id<>p.id OR NEW.outcome NOT IN('passed','failed') OR NEW.evidence='' OR NEW.reference='' OR NEW.next_action='' THEN RAISE EXCEPTION 'Trial outcomes retain evidence, a named owner and next action'; END IF;
 END IF; RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['supplier_fallback_assessment_revisions','supplier_fallback_capability_checks','supplier_fallback_plan_revisions','supplier_fallback_terms_acceptances','supplier_fallback_approvals','supplier_fallback_trials','supplier_fallback_events'] LOOP
 EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION pp060_evidence_guard()',t||'_guard',t);
END LOOP; END $$;
CREATE FUNCTION pp060_disruption_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' OR NOT pp060_authorised(NEW.workspace_id,NEW.shop_id) THEN RAISE EXCEPTION 'Current exact shop fallback authority required'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.actor_id<>current_setting('peppypress.fallback_actor',true) OR jsonb_array_length(NEW.variant_ids)<1 OR jsonb_array_length(NEW.markets)<1 OR NEW.next_action='' OR NEW.trial_failure_action='' THEN RAISE EXCEPTION 'A disruption identifies affected work, its decision owner and next safe action'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['resolved_at','resolution_reason','resolved_by_id','resolved_by_name']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['resolved_at','resolution_reason','resolved_by_id','resolved_by_name']) OR OLD.resolved_at IS NOT NULL OR NEW.resolved_at IS NULL OR NEW.resolution_reason IS NULL OR NEW.resolution_reason='' OR NEW.resolved_by_id<>current_setting('peppypress.fallback_actor',true) OR NOT(pp060_authorised(NEW.workspace_id,NEW.shop_id,true) OR NEW.owner_id=current_setting('peppypress.fallback_actor',true)) THEN RAISE EXCEPTION 'Only an explicit owner or decision-owner resolution closes this exact disruption'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER supplier_fallback_disruption_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fallback_disruptions FOR EACH ROW EXECUTE FUNCTION pp060_disruption_guard();
CREATE FUNCTION pp060_original_outcome_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE i supplier_submission_intents; payload jsonb; source_hash text; item jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Original supplier confirmations are retained'; END IF;
 SELECT * INTO i FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id AND order_id=NEW.order_id;
 IF i.id IS NULL OR NOT pp060_authorised(NEW.workspace_id,i.shop_id,true) OR NEW.actor_id<>current_setting('peppypress.fallback_actor',true) OR i.send_started_at IS NULL OR i.external_reference<>NEW.external_reference OR i.status='running' AND i.lease_expires_at>pp060_time() OR NEW.outcome NOT IN('confirmed_not_submitted','confirmed_stopped') OR i.supplier_order_id IS NOT NULL AND NEW.outcome<>'confirmed_stopped' THEN RAISE EXCEPTION 'Only positive exact owner-confirmed supplier outcomes after the in-flight operation can permit a fallback'; END IF;
 SELECT snapshot,snapshot_hash INTO payload,source_hash FROM supplier_submission_payloads WHERE intent_id=i.id AND workspace_id=NEW.workspace_id;
 payload=COALESCE(payload,i.snapshot); source_hash=COALESCE(source_hash,i.snapshot_hash);
 SELECT value INTO item FROM jsonb_array_elements(payload->'lines') WHERE value->>'lineId'=NEW.line_id::text;
 IF item IS NULL OR NEW.quantity<>(item->>'quantity')::integer OR NEW.snapshot->>'snapshotHash' IS DISTINCT FROM source_hash OR NEW.snapshot->>'externalReference' IS DISTINCT FROM i.external_reference OR NEW.evidence='' OR NEW.reference='' THEN RAISE EXCEPTION 'Positive supplier confirmation covers only the original exact sent line and quantity'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_fallback_original_outcome_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fallback_original_outcomes FOR EACH ROW EXECUTE FUNCTION pp060_original_outcome_guard();
CREATE FUNCTION pp060_route_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p supplier_fallback_plans; r supplier_fallback_plan_revisions; a supplier_fallback_approvals; d supplier_fallback_disruptions; receipt etsy_order_receipts; line etsy_order_transactions; i supplier_submission_intents; payload jsonb; source_hash text; sent jsonb; merchant_owner text; market text;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Exact per-line route decisions remain immutable'; END IF;
 SELECT * INTO line FROM etsy_order_transactions WHERE id=NEW.line_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO receipt FROM etsy_order_receipts WHERE id=line.receipt_id AND workspace_id=NEW.workspace_id AND order_id=NEW.order_id;
 SELECT * INTO r FROM supplier_fallback_plan_revisions WHERE id=NEW.revision_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO p FROM supplier_fallback_plans WHERE id=r.plan_id AND workspace_id=NEW.workspace_id;
 SELECT * INTO a FROM supplier_fallback_approvals WHERE id=NEW.approval_id AND revision_id=r.id AND workspace_id=NEW.workspace_id;
 SELECT * INTO d FROM supplier_fallback_disruptions WHERE id=NEW.disruption_id AND workspace_id=NEW.workspace_id AND resolved_at IS NULL;
 SELECT w.owner_id INTO merchant_owner FROM workspaces w WHERE w.id=NEW.workspace_id;
 SELECT COALESCE((SELECT NULLIF(buyer.payload#>>'{address,countryIso}','') FROM order_buyer_evidence buyer WHERE buyer.workspace_id=NEW.workspace_id AND buyer.order_id=NEW.order_id ORDER BY buyer.sequence DESC LIMIT 1),receipt.country_iso) INTO market;
 IF receipt.id IS NULL OR line.is_digital OR NOT pp060_authorised(NEW.workspace_id,receipt.shop_id) OR NEW.actor_id<>current_setting('peppypress.fallback_actor',true) OR p.shop_id<>receipt.shop_id OR p.variant_id IS DISTINCT FROM line.variant_id OR p.market IS DISTINCT FROM market OR r.number<>p.current_revision OR a.id IS NULL OR a.actor_id IS DISTINCT FROM merchant_owner OR d.id IS NULL OR d.shop_id<>receipt.shop_id OR NOT (d.variant_ids ? line.variant_id::text) OR NOT (d.markets ? market) THEN RAISE EXCEPTION 'Route only one exact authorised physical line under its approved current plan and active disruption'; END IF;
 IF jsonb_typeof(NEW.snapshot->'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(NEW.snapshot->'productionFile') IS DISTINCT FROM 'object' OR NEW.number<>(SELECT COALESCE(max(number),0)+1 FROM supplier_fallback_routes WHERE line_id=NEW.line_id) OR NEW.snapshot->>'lineId'<>line.id::text OR NEW.snapshot->>'orderId'<>receipt.order_id OR NEW.snapshot->>'planRevisionId'<>r.id::text OR NEW.snapshot->>'approvalId'<>a.id::text OR NEW.snapshot->>'market'<>p.market OR NEW.snapshot->>'variantId'<>p.variant_id::text OR (NEW.snapshot->>'quantity')::integer<>GREATEST(0,line.quantity-pp_order_cancelled_quantity(NEW.workspace_id,line.id)) OR (NEW.snapshot->>'quantity')::integer<1 OR (NEW.snapshot->>'quantity')::integer>(r.content->>'maxQuantity')::integer OR NEW.snapshot->'productionFile' IS NULL OR NEW.snapshot->'productionFile'='null'::jsonb THEN RAISE EXCEPTION 'A route retains the whole remaining exact line, approved file and reviewed maximum quantity'; END IF;
 IF EXISTS(SELECT 1 FROM supplier_options WHERE id=r.option_id AND workspace_id=NEW.workspace_id AND withdrawn_at IS NOT NULL) OR (SELECT outcome FROM supplier_fallback_trials WHERE revision_id=r.id ORDER BY sequence DESC LIMIT 1)='failed' THEN RAISE EXCEPTION 'Recheck withdrawal and the latest trial before routing'; END IF;
 SELECT * INTO i FROM supplier_submission_intents WHERE order_id=NEW.order_id AND workspace_id=NEW.workspace_id;
 IF NEW.original_intent_id IS DISTINCT FROM i.id THEN RAISE EXCEPTION 'Preserve the original intent reference even when its exact line is routed elsewhere'; END IF;
 IF i.id IS NOT NULL AND i.send_started_at IS NOT NULL THEN

  SELECT snapshot,snapshot_hash INTO payload,source_hash FROM supplier_submission_payloads WHERE intent_id=i.id AND workspace_id=NEW.workspace_id; payload=COALESCE(payload,i.snapshot); source_hash=COALESCE(source_hash,i.snapshot_hash);
  SELECT value INTO sent FROM jsonb_array_elements(payload->'lines') WHERE value->>'lineId'=NEW.line_id::text;
  IF sent IS NOT NULL AND i.status='running' AND i.lease_expires_at>pp060_time() THEN RAISE EXCEPTION 'An in-flight original supplier operation containing this exact line must finish before an alternative route'; END IF;
  IF sent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_fallback_original_outcomes o WHERE o.workspace_id=NEW.workspace_id AND o.intent_id=i.id AND o.line_id=NEW.line_id AND o.quantity>=(NEW.snapshot->>'quantity')::integer AND o.external_reference=i.external_reference AND o.snapshot->>'snapshotHash'=source_hash AND (i.supplier_order_id IS NULL AND o.outcome IN('confirmed_not_submitted','confirmed_stopped') OR o.outcome='confirmed_stopped') AND (i.last_confirmed_at IS NULL OR o.created_at>=i.last_confirmed_at)) THEN RAISE EXCEPTION 'An unknown or accepted original supplier outcome cannot be blindly rerouted'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER supplier_fallback_route_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_fallback_routes FOR EACH ROW EXECUTE FUNCTION pp060_route_guard();

-- PP060: preserve the PP034 irreversible fence and all PP037 cancellation checks.
-- A retained manual-fallback decision can only subtract its exact line before send.
CREATE OR REPLACE FUNCTION pp_supplier_submission_payload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original supplier_submission_intents;item jsonb;reviewed jsonb;purchased etsy_order_transactions;expected integer;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'The exact supplier send payload is retained';END IF;
 SELECT * INTO original FROM supplier_submission_intents WHERE id=NEW.intent_id AND workspace_id=NEW.workspace_id;
 IF original.id IS NULL OR original.send_started_at IS NOT NULL OR NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,original.shop_id),false) OR NEW.snapshot_hash!~'^[a-f0-9]{64}$' OR NEW.cancellation_fingerprint!~'^[a-f0-9]{64}$' OR (NEW.snapshot-ARRAY['lines','readinessFingerprint']) IS DISTINCT FROM (original.snapshot-ARRAY['lines','readinessFingerprint']) OR jsonb_array_length(NEW.snapshot->'lines')<1 THEN RAISE EXCEPTION 'Only an exact strictly subtractive unsent supplier payload may be pinned';END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.intent_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.intent_id,OLD.created_at) THEN RAISE EXCEPTION 'Supplier send payload identity is retained';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(NEW.snapshot->'lines'))<>(SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(NEW.snapshot->'lines') x) THEN RAISE EXCEPTION 'Each remaining physical line appears once';END IF;
 FOR reviewed IN SELECT value FROM jsonb_array_elements(original.snapshot->'lines') LOOP
  SELECT * INTO purchased FROM etsy_order_transactions WHERE id::text=reviewed->>'lineId' AND workspace_id=NEW.workspace_id;
  expected:=CASE WHEN pp060_primary_line_excluded(NEW.workspace_id,original.order_id,purchased.id) THEN 0 ELSE LEAST((reviewed->>'quantity')::integer,GREATEST(0,COALESCE((purchased.original_snapshot->>'quantity')::integer,purchased.quantity)-pp_order_cancelled_quantity(NEW.workspace_id,purchased.id))) END;
  SELECT value INTO item FROM jsonb_array_elements(NEW.snapshot->'lines') WHERE value->>'lineId'=reviewed->>'lineId';
  IF expected=0 AND item IS NOT NULL OR expected>0 AND (item IS NULL OR (item->>'quantity')::integer<>expected OR item-'quantity' IS DISTINCT FROM reviewed-'quantity') THEN RAISE EXCEPTION 'Only cancelled copies or exact retained manual-fallback lines may be excluded from the original reviewed file and specifications';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.snapshot->'lines') line WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(original.snapshot->'lines') saved WHERE saved->>'lineId'=line->>'lineId')) THEN RAISE EXCEPTION 'No new supplier line may be added without review';END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION pp_supplier_submission_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;purchased etsy_order_transactions;copies bigint:=0;selected jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier intent history is retained';END IF;
 IF NOT COALESCE(pp_supplier_order_authorised(NEW.workspace_id,NEW.shop_id),false) OR NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND workspace_id=NEW.workspace_id AND shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Supplier intent belongs to this authorised exact shop';END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.order_id,NEW.shop_id,NEW.provider,NEW.external_reference,NEW.request_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.order_id,OLD.shop_id,OLD.provider,OLD.external_reference,OLD.request_key,OLD.created_at) OR OLD.send_started_at IS NOT NULL AND (NEW.send_started_at,NEW.connection_id,NEW.connection_generation,NEW.requester_id,NEW.requester_name,NEW.grant_id,NEW.review_fingerprint,NEW.snapshot,NEW.snapshot_hash) IS DISTINCT FROM (OLD.send_started_at,OLD.connection_id,OLD.connection_generation,OLD.requester_id,OLD.requester_name,OLD.grant_id,OLD.review_fingerprint,OLD.snapshot,OLD.snapshot_hash) OR OLD.supplier_order_id IS NOT NULL AND NEW.supplier_order_id IS DISTINCT FROM OLD.supplier_order_id THEN RAISE EXCEPTION 'Original consent, reference, fence and confirmed supplier identity cannot be replaced';END IF;
 ELSE IF NEW.status<>'queued' OR NEW.send_started_at IS NOT NULL OR NEW.supplier_order_id IS NOT NULL OR NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) THEN RAISE EXCEPTION 'A new intent is queued before any network call';END IF;END IF;
 IF TG_OP='INSERT' OR NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.send_started_at IS NOT NULL AND OLD.send_started_at IS NULL THEN
  IF NEW.requester_id IS DISTINCT FROM current_setting('peppypress.supplier_order_actor',true) OR NOT EXISTS(SELECT 1 FROM supplier_account_connections c JOIN supplier_shop_fulfilment f ON f.connection_id=c.id AND f.workspace_id=c.workspace_id WHERE c.id=NEW.connection_id AND c.workspace_id=NEW.workspace_id AND c.generation=NEW.connection_generation AND f.shop_id=NEW.shop_id) OR NOT EXISTS(SELECT 1 FROM etsy_order_receipts r JOIN orders o ON o.id=r.order_id AND o.workspace_id=r.workspace_id WHERE r.order_id=NEW.order_id AND r.workspace_id=NEW.workspace_id AND r.is_paid AND NOT r.is_shipped AND o.status NOT IN('cancelled','unpaid','refunded','partially_refunded')) THEN RAISE EXCEPTION 'An open paid receipt and pinned connection are required immediately before submission';END IF;
  IF NEW.grant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM supplier_fulfilment_grants g WHERE g.id=NEW.grant_id AND g.workspace_id=NEW.workspace_id AND g.shop_id=NEW.shop_id AND g.user_id=NEW.requester_id AND g.revoked_at IS NULL AND g.expires_at>pp_supplier_order_time()) THEN RAISE EXCEPTION 'Original shop grant must remain current';END IF;
  SELECT snapshot INTO selected FROM supplier_submission_payloads WHERE intent_id=NEW.id AND workspace_id=NEW.workspace_id;
  IF NEW.send_started_at IS NOT NULL AND selected IS NULL THEN RAISE EXCEPTION 'Persist the exact effective supplier payload before the send fence';END IF;
  selected:=COALESCE(selected,NEW.snapshot);
  IF jsonb_typeof(selected->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(selected->'lines')<1 OR selected->>'orderId' IS DISTINCT FROM NEW.order_id OR selected->>'shopId' IS DISTINCT FROM NEW.shop_id OR selected->>'connectionId' IS DISTINCT FROM NEW.connection_id::text THEN RAISE EXCEPTION 'Pin exact remaining physical scope and connection';END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(selected->'lines'))<>(SELECT count(DISTINCT value->>'lineId') FROM jsonb_array_elements(selected->'lines')) OR jsonb_array_length(selected->'lines')<>(SELECT count(*) FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE r.order_id=NEW.order_id AND t.workspace_id=NEW.workspace_id AND NOT t.is_digital AND NOT pp060_primary_line_excluded(NEW.workspace_id,NEW.order_id,t.id) AND COALESCE((t.original_snapshot->>'quantity')::integer,t.quantity)>pp_order_cancelled_quantity(NEW.workspace_id,t.id)) THEN RAISE EXCEPTION 'Every uncancelled physical transaction still assigned to PrintShrimp appears exactly once';END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(selected->'lines') LOOP
   SELECT t.* INTO purchased FROM etsy_order_transactions t JOIN etsy_order_receipts r ON r.id=t.receipt_id AND r.workspace_id=t.workspace_id WHERE t.id=(item->>'lineId')::uuid AND t.workspace_id=NEW.workspace_id AND r.order_id=NEW.order_id AND NOT t.is_digital;
   IF purchased.id IS NULL OR pp060_primary_line_excluded(NEW.workspace_id,NEW.order_id,purchased.id) OR (item->>'quantity')::integer<1 OR COALESCE((purchased.original_snapshot->>'quantity')::integer,purchased.quantity)-pp_order_cancelled_quantity(NEW.workspace_id,purchased.id)<>(item->>'quantity')::integer OR purchased.variant_id::text IS DISTINCT FROM item->>'variantId' OR NOT EXISTS(SELECT 1 FROM artwork_renders a WHERE a.id=(item->'file'->>'renderId')::uuid AND a.workspace_id=NEW.workspace_id AND a.status='completed' AND a.output_key=item->'file'->>'objectKey' AND a.output_sha256=item->'file'->>'checksum' AND a.output_byte_size=(item->'file'->>'byteSize')::integer AND a.output_byte_size<=50000000) THEN RAISE EXCEPTION 'Exact remaining quantity, variant and approved file required';END IF;copies:=copies+(item->>'quantity')::integer;
  END LOOP;
  IF copies>50 THEN RAISE EXCEPTION 'At most fifty physical copies per supplier order';END IF;
 END IF;RETURN NEW;
END $$;

