BEGIN;
-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "pricing_revision_id" UUID;

-- CreateTable
CREATE TABLE "pricing_profiles" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_revisions" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "effective_from" TIMESTAMPTZ(6),
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_versions" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "revision_id" UUID NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "exception_reason" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_sale_snapshots" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version_id" UUID NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "purchase_at" TIMESTAMPTZ(6) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_hash" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_sale_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pricing_profiles_workspace_updated_idx" ON "pricing_profiles"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_profiles_scope_key" ON "pricing_profiles"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_profiles_variant_market_key" ON "pricing_profiles"("workspace_id", "variant_id", "market");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_profiles_request_key" ON "pricing_profiles"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_revisions_number_key" ON "pricing_revisions"("profile_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_revisions_scope_key" ON "pricing_revisions"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_revisions_request_key" ON "pricing_revisions"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_revision_id_key" ON "pricing_versions"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_approval_request_id_key" ON "pricing_versions"("approval_request_id");

-- CreateIndex
CREATE INDEX "pricing_versions_lookup_idx" ON "pricing_versions"("profile_id", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_number_key" ON "pricing_versions"("profile_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_effective_key" ON "pricing_versions"("profile_id", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_revision_scope_key" ON "pricing_versions"("revision_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_request_scope_key" ON "pricing_versions"("approval_request_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_scope_key" ON "pricing_versions"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "pricing_sale_snapshots_purchase_idx" ON "pricing_sale_snapshots"("workspace_id", "purchase_at");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_sale_snapshots_request_key" ON "pricing_sale_snapshots"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_pricing_revision_id_key" ON "approval_requests"("pricing_revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_pricing_scope_key" ON "approval_requests"("pricing_revision_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_pricing_revision_id_workspace_id_fkey" FOREIGN KEY ("pricing_revision_id", "workspace_id") REFERENCES "pricing_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_profiles" ADD CONSTRAINT "pricing_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_profiles" ADD CONSTRAINT "pricing_profiles_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_revisions" ADD CONSTRAINT "pricing_revisions_profile_id_workspace_id_fkey" FOREIGN KEY ("profile_id", "workspace_id") REFERENCES "pricing_profiles"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_versions" ADD CONSTRAINT "pricing_versions_profile_id_workspace_id_fkey" FOREIGN KEY ("profile_id", "workspace_id") REFERENCES "pricing_profiles"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_versions" ADD CONSTRAINT "pricing_versions_revision_id_workspace_id_fkey" FOREIGN KEY ("revision_id", "workspace_id") REFERENCES "pricing_revisions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_versions" ADD CONSTRAINT "pricing_versions_approval_request_id_workspace_id_fkey" FOREIGN KEY ("approval_request_id", "workspace_id") REFERENCES "approval_requests"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "pricing_sale_snapshots" ADD CONSTRAINT "pricing_sale_snapshots_version_id_workspace_id_fkey" FOREIGN KEY ("version_id", "workspace_id") REFERENCES "pricing_versions"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Pricing is a separate exact-version PP-005 subject, with no artificial listing.
ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check;
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (
  (subject_kind='title' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NULL) OR
  (subject_kind='personalisation' AND listing_id IS NOT NULL AND personalisation_revision_id IS NOT NULL AND personalisation_preview_id IS NOT NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_spend' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_quality' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NOT NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='pricing' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NOT NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object')
);
ALTER TABLE pricing_profiles ADD CONSTRAINT pricing_profiles_values_check CHECK(market ~ '^[A-Z]{2}$' AND market<>'UK' AND current_revision>0 AND request_fingerprint ~ '^[0-9a-f]{64}$');
ALTER TABLE pricing_revisions ADD CONSTRAINT pricing_revisions_values_check CHECK(number>0 AND snapshot_hash ~ '^[0-9a-f]{64}$' AND request_fingerprint ~ '^[0-9a-f]{64}$' AND COALESCE(jsonb_typeof(snapshot)='object' AND snapshot->>'profileId'=profile_id::text AND (snapshot->>'revision')::int=number AND jsonb_typeof(snapshot->'inputs')='object' AND jsonb_typeof(snapshot->'source')='object' AND jsonb_typeof(snapshot->'calculation')='object',false));
ALTER TABLE pricing_versions ADD CONSTRAINT pricing_versions_values_check CHECK(number>0 AND snapshot_hash ~ '^[0-9a-f]{64}$' AND effective_at>=created_at AND jsonb_typeof(snapshot)='object');
ALTER TABLE pricing_sale_snapshots ADD CONSTRAINT pricing_sales_values_check CHECK(quantity BETWEEN 1 AND 999 AND purchase_at<=created_at AND request_fingerprint ~ '^[0-9a-f]{64}$' AND snapshot_hash ~ '^[0-9a-f]{64}$' AND COALESCE(jsonb_typeof(snapshot)='object' AND snapshot->>'versionId'=version_id::text AND (snapshot->>'quantity')::int=quantity,false));

CREATE FUNCTION pp_pricing_inputs_valid(s jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE f text; i jsonb; n numeric;
BEGIN
  i:=s->'inputs';
  IF NOT COALESCE(jsonb_typeof(i)='object' AND i->>'currency' IN ('GBP','EUR','USD','CAD','AUD') AND (i->'feeBasis'='null'::jsonb OR i->>'feeBasis' IN ('net_item','net_item_and_delivery')),false) THEN RETURN false; END IF;
  FOREACH f IN ARRAY ARRAY['itemPriceMinor','discountMinor','buyerDeliveryMinor','productionCostMinor','shippingCostMinor','paymentFixedMinor','listingFeeMinor','otherCostMinor','minNetItemPriceMinor','maxDiscountBps','targetContributionMinor','transactionFeeBps','paymentFeeBps'] LOOP
    IF NOT (i ? f) THEN RETURN false; END IF;
    IF i->f <> 'null'::jsonb THEN
      IF jsonb_typeof(i->f)<>'number' OR NOT (i->>f ~ '^[0-9]+$') THEN RETURN false; END IF;
      n:=(i->>f)::numeric;
      IF n<0 OR n>(CASE WHEN f IN ('maxDiscountBps','transactionFeeBps','paymentFeeBps') THEN 10000 ELSE 1000000000 END) THEN RETURN false; END IF;
    END IF;
  END LOOP;
  IF i->'itemPriceMinor'<>'null'::jsonb AND i->'discountMinor'<>'null'::jsonb AND (i->>'discountMinor')::numeric>(i->>'itemPriceMinor')::numeric THEN RETURN false; END IF;
  RETURN true;
END $$;
ALTER TABLE pricing_revisions ADD CONSTRAINT pricing_revisions_inputs_check CHECK(pp_pricing_inputs_valid(snapshot));

CREATE FUNCTION pp_pricing_complete(s jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE f text;
BEGIN
  IF NOT pp_pricing_inputs_valid(s) OR NOT COALESCE(s->'calculation'->>'complete'='true' AND length(btrim(s->>'assumptionReference'))>0,false) THEN RETURN false; END IF;
  FOREACH f IN ARRAY ARRAY['itemPriceMinor','discountMinor','buyerDeliveryMinor','productionCostMinor','shippingCostMinor','paymentFixedMinor','listingFeeMinor','otherCostMinor','minNetItemPriceMinor','maxDiscountBps','targetContributionMinor','transactionFeeBps','paymentFeeBps','feeBasis'] LOOP
    IF s->'inputs'->f IS NULL OR s->'inputs'->f='null'::jsonb THEN RETURN false; END IF;
  END LOOP;
  IF s->'source'->>'kind'='assumption' AND NOT COALESCE(length(btrim(s->'source'->>'reference'))>0,false) THEN RETURN false; END IF;
  RETURN true;
END $$;
CREATE FUNCTION pp_pricing_has_breach(s jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE((s->'inputs'->>'itemPriceMinor')::numeric-(s->'inputs'->>'discountMinor')::numeric < (s->'inputs'->>'minNetItemPriceMinor')::numeric OR (s->'inputs'->>'discountMinor')::numeric*10000 > (s->'inputs'->>'itemPriceMinor')::numeric*(s->'inputs'->>'maxDiscountBps')::numeric,false)
$$;

CREATE FUNCTION pp_pricing_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Pricing proposals, approvals and sale snapshots are retained immutable evidence'; END $$;
CREATE TRIGGER pricing_revisions_immutable BEFORE UPDATE OR DELETE ON pricing_revisions FOR EACH ROW EXECUTE FUNCTION pp_pricing_immutable();
CREATE TRIGGER pricing_versions_immutable BEFORE UPDATE OR DELETE ON pricing_versions FOR EACH ROW EXECUTE FUNCTION pp_pricing_immutable();
CREATE TRIGGER pricing_sales_immutable BEFORE UPDATE OR DELETE ON pricing_sale_snapshots FOR EACH ROW EXECUTE FUNCTION pp_pricing_immutable();

CREATE FUNCTION pp_pricing_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Pricing profiles and their history are retained'; END IF;
  IF (NEW.id,NEW.workspace_id,NEW.product_id,NEW.variant_id,NEW.market,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.product_id,OLD.variant_id,OLD.market,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) OR NEW.current_revision<>OLD.current_revision+1 THEN RAISE EXCEPTION 'Pricing profile identity is immutable and its revision advances once'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pricing_revisions r WHERE r.profile_id=NEW.id AND r.number=NEW.current_revision) OR EXISTS(SELECT 1 FROM approval_requests a JOIN pricing_revisions r ON r.id=a.pricing_revision_id WHERE r.profile_id=NEW.id AND a.status='pending') THEN RAISE EXCEPTION 'Save a complete new revision and supersede its pending review atomically'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_profiles_guard BEFORE UPDATE OR DELETE ON pricing_profiles FOR EACH ROW EXECUTE FUNCTION pp_pricing_profile_guard();
CREATE FUNCTION pp_pricing_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p pricing_profiles%ROWTYPE; v product_variants%ROWTYPE; product products%ROWTYPE; mapping supplier_variant_mappings%ROWTYPE; option supplier_options%ROWTYPE; previous integer;
BEGIN
  SELECT * INTO p FROM pricing_profiles WHERE id=NEW.profile_id AND workspace_id=NEW.workspace_id FOR UPDATE;
  SELECT * INTO v FROM product_variants WHERE id=p.variant_id AND product_id=p.product_id AND workspace_id=p.workspace_id;
  SELECT * INTO product FROM products WHERE id=v.product_id;
  SELECT max(number) INTO previous FROM pricing_revisions WHERE profile_id=p.id;
  IF p.id IS NULL OR v.status='archived' OR NEW.number<>COALESCE(previous,0)+1 OR NOT COALESCE(NEW.snapshot->>'market'=p.market AND NEW.snapshot->'variant'->>'id'=v.id::text AND NEW.snapshot->'variant'->>'productId'=v.product_id::text AND NEW.snapshot->'variant'->>'sku'=v.sku AND NEW.snapshot->'variant'->>'title'=product.name AND NEW.snapshot->'variant'->>'type'=product.type AND (NEW.snapshot->'source'->>'capturedAt')::timestamptz=NEW.created_at,false) THEN RAISE EXCEPTION 'Snapshot the exact workspace SKU, market and current cost capture'; END IF;
  IF (NEW.snapshot->>'effectiveFrom')::timestamptz IS DISTINCT FROM NEW.effective_from THEN RAISE EXCEPTION 'Pricing effective date must match the retained proposal'; END IF;
  IF product.type='digital' THEN
    IF NOT COALESCE(NEW.snapshot->'source'->>'kind'='digital' AND NEW.snapshot->'inputs'->>'productionCostMinor'='0' AND NEW.snapshot->'inputs'->>'shippingCostMinor'='0' AND NEW.snapshot->'source'->'mappingId'='null'::jsonb,false) THEN RAISE EXCEPTION 'Digital pricing explicitly records zero physical production and shipping'; END IF;
  ELSE
    SELECT * INTO mapping FROM supplier_variant_mappings WHERE variant_id=v.id AND workspace_id=p.workspace_id AND market=p.market ORDER BY number DESC LIMIT 1;
    IF mapping.id IS NOT NULL THEN SELECT * INTO option FROM supplier_options WHERE id=mapping.option_id; END IF;
    IF NOT COALESCE(NEW.snapshot->'source'->>'kind' IN ('supplier','assumption'),false) OR NEW.snapshot->'source'->>'mappingId' IS DISTINCT FROM mapping.id::text OR NEW.snapshot->'source'->>'optionId' IS DISTINCT FROM option.id::text OR NEW.snapshot->'source'->'recordedCosts'->>'currency' IS DISTINCT FROM option.costs->>'currency' OR NEW.snapshot->'source'->'recordedCosts'->'productionCostMinor' IS DISTINCT FROM COALESCE(option.costs->'unitCostMinor','null'::jsonb) OR NEW.snapshot->'source'->'recordedCosts'->'shippingCostMinor' IS DISTINCT FROM COALESCE(option.costs->'shippingCostMinor','null'::jsonb) THEN RAISE EXCEPTION 'Pricing must retain the current mapped supplier quote separately from operator assumptions'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_revisions_guard BEFORE INSERT ON pricing_revisions FOR EACH ROW EXECUTE FUNCTION pp_pricing_revision_guard();
CREATE FUNCTION pp_pricing_profile_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid;
BEGIN
  IF TG_TABLE_NAME='pricing_profiles' THEN pid:=NEW.id; ELSE pid:=NEW.profile_id; END IF;
  IF NOT EXISTS(SELECT 1 FROM pricing_profiles p JOIN pricing_revisions r ON r.profile_id=p.id AND r.number=p.current_revision WHERE p.id=pid) THEN RAISE EXCEPTION 'A pricing profile must have its complete current immutable revision'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER pricing_profiles_complete AFTER INSERT OR UPDATE ON pricing_profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_pricing_profile_complete();
CREATE CONSTRAINT TRIGGER pricing_revisions_complete AFTER INSERT ON pricing_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_pricing_profile_complete();

CREATE FUNCTION pp_pricing_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r pricing_revisions%ROWTYPE; p pricing_profiles%ROWTYPE;
BEGIN
  IF TG_OP='DELETE' THEN IF OLD.subject_kind='pricing' THEN RAISE EXCEPTION 'Pricing decisions are retained'; END IF; RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND OLD.subject_kind='pricing' THEN
    IF OLD.status<>'pending' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Terminal pricing decisions are immutable'; END IF;
    IF (NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.pricing_revision_id,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.pricing_revision_id,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) THEN RAISE EXCEPTION 'Pricing approval snapshots are immutable'; END IF;
  END IF;
  IF NEW.subject_kind<>'pricing' THEN RETURN NEW; END IF;
  SELECT * INTO r FROM pricing_revisions WHERE id=NEW.pricing_revision_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO p FROM pricing_profiles WHERE id=r.profile_id AND workspace_id=r.workspace_id;
  IF TG_OP='INSERT' OR NEW.status IN ('approved','changes_requested') THEN
    IF r.id IS NULL OR r.number<>p.current_revision OR NEW.title_version<>r.number OR NEW.subject_snapshot IS DISTINCT FROM r.snapshot OR NOT pp_pricing_complete(r.snapshot) OR EXISTS(SELECT 1 FROM product_variants WHERE id=p.variant_id AND status='archived') THEN RAISE EXCEPTION 'Review the exact current complete pricing proposal'; END IF;
    IF pp_pricing_has_breach(r.snapshot) AND NOT COALESCE(length(btrim(r.snapshot->>'exceptionRequestedReason'))>0,false) THEN RAISE EXCEPTION 'A floor or discount exception needs an exact requested reason'; END IF;
  END IF;
  IF NEW.status IN ('approved','changes_requested') THEN
    IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=NEW.decision_actor_id LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE w.id=NEW.workspace_id AND actor.id=NEW.approver_id AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND ((actor.id=w.owner_id AND actor.role='seller') OR (m.role='reviewer' AND actor.role IN ('seller','admin') AND NEW.authorized_by_id=w.owner_id AND NEW.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'Only the current named merchant approver can decide pricing'; END IF;
    IF NEW.status='approved' AND pp_pricing_has_breach(r.snapshot) AND NOT COALESCE(length(btrim(NEW.decision_reason))>0,false) THEN RAISE EXCEPTION 'Approving this exact pricing exception requires an explicit decision reason'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_requests_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_pricing_request_guard();

CREATE FUNCTION pp_pricing_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r pricing_revisions%ROWTYPE; a approval_requests%ROWTYPE; previous pricing_versions%ROWTYPE; expected timestamptz;
BEGIN
  SELECT * INTO r FROM pricing_revisions WHERE id=NEW.revision_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO a FROM approval_requests WHERE id=NEW.approval_request_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO previous FROM pricing_versions WHERE profile_id=NEW.profile_id ORDER BY effective_at DESC LIMIT 1;
  expected:=GREATEST(r.effective_from,a.decision_at);
  IF r.id IS NULL OR a.subject_kind<>'pricing' OR a.status<>'approved' OR a.pricing_revision_id<>r.id OR r.profile_id<>NEW.profile_id OR NEW.snapshot IS DISTINCT FROM r.snapshot OR NEW.snapshot IS DISTINCT FROM a.subject_snapshot OR NEW.actor_id<>a.decision_actor_id OR NEW.actor_name<>a.decision_actor_name OR NEW.created_at<>a.decision_at OR NEW.effective_at<>expected OR NEW.number<>COALESCE(previous.number,0)+1 OR (previous.id IS NOT NULL AND NEW.effective_at<=previous.effective_at) OR NOT pp_pricing_complete(NEW.snapshot) THEN RAISE EXCEPTION 'An approved price requires its exact once-only PP-005 consent and monotonic effective time'; END IF;
  IF pp_pricing_has_breach(NEW.snapshot) THEN IF NEW.exception_reason IS DISTINCT FROM a.decision_reason OR NOT COALESCE(length(btrim(NEW.exception_reason))>0,false) THEN RAISE EXCEPTION 'Retain the merchant decision reason for the exact pricing exception'; END IF;
  ELSIF NEW.exception_reason IS NOT NULL THEN RAISE EXCEPTION 'A normal price does not inherit a previous exception'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_versions_guard BEFORE INSERT ON pricing_versions FOR EACH ROW EXECUTE FUNCTION pp_pricing_version_guard();
CREATE FUNCTION pp_pricing_sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v pricing_versions%ROWTYPE; latest uuid;
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=w.owner_id WHERE w.id=NEW.workspace_id AND actor.id=NEW.actor_id AND actor.role='seller' AND actor."emailVerified" AND NOT COALESCE(actor.banned,false)) THEN RAISE EXCEPTION 'Only the verified merchant owner may record sale pricing evidence'; END IF;
  SELECT * INTO v FROM pricing_versions WHERE id=NEW.version_id AND workspace_id=NEW.workspace_id;
  SELECT id INTO latest FROM pricing_versions WHERE profile_id=v.profile_id AND workspace_id=NEW.workspace_id AND effective_at<=NEW.purchase_at ORDER BY effective_at DESC LIMIT 1;
  IF v.id IS NULL OR latest IS DISTINCT FROM v.id OR NEW.snapshot->'pricing' IS DISTINCT FROM v.snapshot OR NEW.snapshot->>'version' IS DISTINCT FROM v.number::text OR NEW.snapshot->>'effectiveAt' IS NULL OR (NEW.snapshot->>'effectiveAt')::timestamptz<>v.effective_at OR NEW.snapshot->>'approvalRequestId' IS DISTINCT FROM v.approval_request_id OR NEW.snapshot->>'exceptionReason' IS DISTINCT FROM v.exception_reason THEN RAISE EXCEPTION 'A sale retains the exact approved pricing effective at purchase, never import time or future prices'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_sales_guard BEFORE INSERT ON pricing_sale_snapshots FOR EACH ROW EXECUTE FUNCTION pp_pricing_sale_guard();

COMMIT;

