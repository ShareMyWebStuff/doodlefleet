BEGIN;
-- CreateTable
CREATE TABLE "listing_publication_settings" (
    "listing_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "content" JSONB NOT NULL,
    "last_request_key" UUID NOT NULL,
    "last_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listing_publication_settings_pkey" PRIMARY KEY ("listing_id")
);

-- CreateTable
CREATE TABLE "listing_publication_signoffs" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "revision" INTEGER NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "rule_set_version" VARCHAR(100) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "validation" JSONB NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "note" VARCHAR(4000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listing_publication_signoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "listing_publication_settings_scope_key" ON "listing_publication_settings"("listing_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "listing_publication_signoffs_approval_request_id_key" ON "listing_publication_signoffs"("approval_request_id");

-- CreateIndex
CREATE INDEX "listing_publication_signoffs_listing_created_idx" ON "listing_publication_signoffs"("workspace_id", "listing_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "listing_publication_signoffs_material_key" ON "listing_publication_signoffs"("workspace_id", "listing_id", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "listing_publication_signoffs_request_key" ON "listing_publication_signoffs"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "listing_publication_signoffs_revision_key" ON "listing_publication_signoffs"("listing_id", "revision");

-- AddForeignKey
ALTER TABLE "listing_publication_settings" ADD CONSTRAINT "listing_publication_settings_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_publication_settings" ADD CONSTRAINT "listing_publication_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_publication_signoffs" ADD CONSTRAINT "listing_publication_signoffs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_publication_signoffs" ADD CONSTRAINT "listing_publication_signoffs_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_publication_signoffs" ADD CONSTRAINT "listing_publication_signoffs_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "listing_publication_signoffs" ADD CONSTRAINT "listing_publication_signoffs_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- A full-listing sign-off is a distinct PP005 subject. It cannot be confused
-- with title-only consent, a completed checklist or a publication operation.
ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check;
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (
  (subject_kind='title' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NULL) OR
  (subject_kind='personalisation' AND listing_id IS NOT NULL AND personalisation_revision_id IS NOT NULL AND personalisation_preview_id IS NOT NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_spend' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='supplier_quality' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NOT NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='pricing' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NOT NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object') OR
  (subject_kind='listing_publication' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND pricing_revision_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot)='object')
);
CREATE FUNCTION pp_listing_publication_actor_allowed(workspace_value text, actor_value text, owner_only boolean) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=actor_value LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE w.id=workspace_value AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND ((actor.id=w.owner_id AND actor.role='seller') OR (NOT owner_only AND m.role='operator' AND actor.role IN ('seller','admin'))));
$$;
CREATE FUNCTION pp_listing_publication_content_valid(value jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE field text; entry jsonb;
BEGIN
  IF jsonb_typeof(value)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(value))<>15 THEN RETURN false; END IF;
  FOR field,entry IN SELECT key,val FROM jsonb_each(value) AS entries(key,val) LOOP
    IF field IN ('taxonomyId','categoryName','whoMade','whenMade','categoryAttributes','categoryAttributesReference','shippingProfileId','readinessStateId','imagePolicyBasis','imagePolicyReference','returnPolicyId','returnPolicyExemption') THEN
      IF jsonb_typeof(entry)<>'string' OR length(entry#>>'{}')>4000 THEN RETURN false; END IF;
    ELSIF field='isSupply' THEN IF jsonb_typeof(entry) NOT IN ('boolean','null') THEN RETURN false; END IF;
    ELSIF field='categoryAttributesReviewed' THEN IF jsonb_typeof(entry)<>'boolean' THEN RETURN false; END IF;
    ELSIF field='quantity' THEN IF entry<>'null'::jsonb AND (jsonb_typeof(entry)<>'number' OR NOT(entry#>>'{}' ~ '^[0-9]+$') OR (entry#>>'{}')::numeric>2147483000) THEN RETURN false; END IF;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END $$;
ALTER TABLE listing_publication_settings ADD CONSTRAINT listing_publication_settings_values_check CHECK (version>0 AND last_fingerprint ~ '^[a-f0-9]{64}$' AND length(actor_id)>0 AND length(actor_name)>0 AND pp_listing_publication_content_valid(content));
ALTER TABLE listing_publication_signoffs ADD CONSTRAINT listing_publication_signoffs_values_check CHECK (revision>0 AND channel='etsy' AND fingerprint ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$' AND length(rule_set_version)>0 AND length(actor_id)>0 AND length(actor_name)>0 AND jsonb_typeof(snapshot)='object' AND jsonb_typeof(validation)='object');
CREATE FUNCTION pp_listing_publication_settings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Recorded listing review settings are retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.actor_id,false) OR NOT EXISTS(SELECT 1 FROM listings WHERE id=NEW.listing_id AND workspace_id=NEW.workspace_id AND status='draft') THEN RAISE EXCEPTION 'Only a current owner or operator may edit settings for this workspace draft'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.listing_id,NEW.workspace_id,NEW.created_at) IS DISTINCT FROM (OLD.listing_id,OLD.workspace_id,OLD.created_at) OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Listing review settings retain their identity and advance one version'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_publication_settings_guard BEFORE INSERT OR UPDATE OR DELETE ON listing_publication_settings FOR EACH ROW EXECUTE FUNCTION pp_listing_publication_settings_guard();

CREATE FUNCTION pp_listing_publication_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN IF OLD.subject_kind='listing_publication' THEN RAISE EXCEPTION 'Listing sign-off decisions are retained'; END IF; RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND (OLD.subject_kind='listing_publication' OR NEW.subject_kind='listing_publication') THEN RAISE EXCEPTION 'Listing sign-off decisions and their exact snapshot are immutable'; END IF;
  IF NEW.subject_kind<>'listing_publication' THEN RETURN NEW; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.decision_actor_id,true) OR NEW.status<>'approved' OR NEW.approver_id<>NEW.decision_actor_id OR NEW.requester_id<>NEW.decision_actor_id OR NEW.authorized_by_id IS NOT NULL OR NEW.authorized_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM listings l WHERE l.id=NEW.listing_id AND l.workspace_id=NEW.workspace_id AND l.status='draft' AND l.title_version=NEW.title_version AND l.title=NEW.submitted_title AND NEW.subject_snapshot->'listingRevision'->'listing'->>'id'=l.id AND NEW.subject_snapshot->'listingRevision'->'listing'->>'title'=l.title) THEN RAISE EXCEPTION 'Only the current owner may sign off the exact saved draft through listing review'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_publication_approval_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_listing_publication_approval_guard();

CREATE FUNCTION pp_listing_publication_signoff_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE consent approval_requests%ROWTYPE; prior integer;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Exact listing sign-off revisions are immutable'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  SELECT * INTO consent FROM approval_requests WHERE id=NEW.approval_request_id;
  SELECT max(revision) INTO prior FROM listing_publication_signoffs WHERE listing_id=NEW.listing_id AND workspace_id=NEW.workspace_id;
  IF NOT COALESCE(pp_listing_publication_actor_allowed(NEW.workspace_id,NEW.actor_id,true) AND consent.subject_kind='listing_publication' AND consent.status='approved' AND consent.workspace_id=NEW.workspace_id AND consent.listing_id=NEW.listing_id AND consent.decision_actor_id=NEW.actor_id AND consent.decision_actor_name=NEW.actor_name AND consent.decision_at=NEW.created_at AND consent.decision_reason=NEW.note AND consent.subject_snapshot->'listingRevision'=NEW.snapshot AND consent.subject_snapshot->'validation'=NEW.validation AND consent.subject_snapshot->>'fingerprint'=NEW.fingerprint AND NEW.validation->'ruleSet'->>'version'=NEW.rule_set_version AND NEW.validation->'ruleSet'->>'channel'=NEW.channel AND NEW.validation->'blocking'='[]'::jsonb AND NEW.snapshot->'destination'->>'shopId'=NEW.shop_id AND NEW.snapshot->'destination'->>'channel'=NEW.channel AND NEW.revision=COALESCE(prior,0)+1,false) THEN RAISE EXCEPTION 'A listing sign-off requires its exact owner consent, destination, rule set and successful validation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_publication_signoffs_guard BEFORE INSERT OR UPDATE OR DELETE ON listing_publication_signoffs FOR EACH ROW EXECUTE FUNCTION pp_listing_publication_signoff_guard();
CREATE FUNCTION pp_listing_publication_consent_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.subject_kind='listing_publication' AND NOT EXISTS(SELECT 1 FROM listing_publication_signoffs WHERE approval_request_id=NEW.id AND workspace_id=NEW.workspace_id AND listing_id=NEW.listing_id) THEN RAISE EXCEPTION 'Listing consent and its immutable rendered revision must be saved together'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER listing_publication_consent_complete AFTER INSERT ON approval_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_listing_publication_consent_complete();
COMMIT;

