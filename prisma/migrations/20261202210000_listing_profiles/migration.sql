BEGIN;

CREATE TABLE "listing_profiles" (
  "id" UUID NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "current_version" INTEGER NOT NULL DEFAULT 1,
  "create_request_key" UUID NOT NULL,
  "create_fingerprint" VARCHAR(64) NOT NULL,
  "actor_id" TEXT NOT NULL,
  "actor_name" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "listing_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "listing_profiles_scope_key" ON "listing_profiles"("id", "workspace_id");
CREATE UNIQUE INDEX "listing_profiles_create_request_key" ON "listing_profiles"("workspace_id", "create_request_key");
CREATE INDEX "listing_profiles_workspace_updated_idx" ON "listing_profiles"("workspace_id", "updated_at");
ALTER TABLE "listing_profiles" ADD CONSTRAINT "listing_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "listing_profile_versions" (
  "id" UUID NOT NULL,
  "profile_id" UUID NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "fields" JSONB NOT NULL,
  "snapshot_hash" VARCHAR(64) NOT NULL,
  "request_key" UUID NOT NULL,
  "fingerprint" VARCHAR(64) NOT NULL,
  "actor_id" TEXT NOT NULL,
  "actor_name" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "listing_profile_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "listing_profile_versions_scope_key" ON "listing_profile_versions"("id", "profile_id", "workspace_id");
CREATE UNIQUE INDEX "listing_profile_versions_number_key" ON "listing_profile_versions"("profile_id", "number");
CREATE UNIQUE INDEX "listing_profile_versions_request_key" ON "listing_profile_versions"("profile_id", "request_key");
ALTER TABLE "listing_profile_versions" ADD CONSTRAINT "listing_profile_versions_profile_id_workspace_id_fkey" FOREIGN KEY ("profile_id", "workspace_id") REFERENCES "listing_profiles"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "listing_profile_applications" (
  "id" UUID NOT NULL,
  "editor_version" INTEGER NOT NULL,
  "profile_id" UUID NOT NULL,
  "version_id" UUID NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "listing_id" TEXT NOT NULL,
  "fields" JSONB NOT NULL,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "request_key" UUID NOT NULL,
  "fingerprint" VARCHAR(64) NOT NULL,
  "actor_id" TEXT NOT NULL,
  "actor_name" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "listing_profile_applications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "listing_profile_applications_request_key" ON "listing_profile_applications"("workspace_id", "request_key");
CREATE INDEX "listing_profile_applications_listing_created_idx" ON "listing_profile_applications"("workspace_id", "listing_id", "created_at");
CREATE INDEX "listing_profile_applications_profile_listing_idx" ON "listing_profile_applications"("profile_id", "listing_id", "created_at");
ALTER TABLE "listing_profile_applications" ADD CONSTRAINT "listing_profile_applications_profile_id_workspace_id_fkey" FOREIGN KEY ("profile_id", "workspace_id") REFERENCES "listing_profiles"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "listing_profile_applications" ADD CONSTRAINT "listing_profile_applications_version_id_profile_id_workspa_fkey" FOREIGN KEY ("version_id", "profile_id", "workspace_id") REFERENCES "listing_profile_versions"("id", "profile_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "listing_profile_applications" ADD CONSTRAINT "listing_profile_applications_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Inclusion is represented by a JSON property; omitted and included-but-blank
-- values remain distinct. Neither permits clearing through application.
CREATE FUNCTION pp_listing_profile_fields_valid(value jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE field text; item jsonb; tags jsonb;
BEGIN
  IF jsonb_typeof(value)<>'object' THEN RETURN false; END IF;
  FOR field,item IN SELECT key,val FROM jsonb_each(value) AS entries(key,val) LOOP
    IF field NOT IN ('description','tags','channel','market','currency') THEN RETURN false; END IF;
    IF field='tags' THEN
      IF jsonb_typeof(item)<>'array' OR jsonb_array_length(item)>20 THEN RETURN false; END IF;
      tags:=item;
      FOR item IN SELECT val FROM jsonb_array_elements(tags) AS entries(val) LOOP
        IF jsonb_typeof(item)<>'string' OR length(btrim(item#>>'{}')) NOT BETWEEN 1 AND 100 THEN RETURN false; END IF;
      END LOOP;
      IF (SELECT count(DISTINCT lower(val#>>'{}')) FROM jsonb_array_elements(tags) AS entries(val))<>jsonb_array_length(tags) THEN RETURN false; END IF;
    ELSE
      IF jsonb_typeof(item)<>'string' THEN RETURN false; END IF;
      IF field='description' AND length(item#>>'{}')>10000 THEN RETURN false; END IF;
      IF field='channel' AND item#>>'{}' NOT IN ('','etsy','shopify','woocommerce') THEN RETURN false; END IF;
      IF field='market' AND item#>>'{}'<>'' AND NOT (item#>>'{}' ~ '^[A-Z]{2}$') THEN RETURN false; END IF;
      IF field='currency' AND item#>>'{}' NOT IN ('','GBP','EUR','USD','CAD','AUD') THEN RETURN false; END IF;
    END IF;
  END LOOP;
  RETURN true;
END $$;
ALTER TABLE listing_profiles ADD CONSTRAINT listing_profiles_values_check CHECK (current_version>0 AND length(btrim(name))>0 AND create_fingerprint ~ '^[a-f0-9]{64}$' AND length(actor_id)>0 AND length(actor_name)>0);
ALTER TABLE listing_profile_versions ADD CONSTRAINT listing_profile_versions_values_check CHECK (number>0 AND length(btrim(name))>0 AND snapshot_hash ~ '^[a-f0-9]{64}$' AND fingerprint ~ '^[a-f0-9]{64}$' AND length(actor_id)>0 AND length(actor_name)>0 AND pp_listing_profile_fields_valid(fields));
ALTER TABLE listing_profile_applications ADD CONSTRAINT listing_profile_applications_values_check CHECK (editor_version>0 AND fingerprint ~ '^[a-f0-9]{64}$' AND length(actor_id)>0 AND length(actor_name)>0);

CREATE FUNCTION pp_listing_profile_actor_allowed(workspace_value text, actor_value text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=actor_value LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE w.id=workspace_value AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND ((actor.id=w.owner_id AND actor.role='seller') OR (m.role='operator' AND actor.role IN ('seller','admin'))));
$$;
CREATE FUNCTION pp_listing_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Listing profile history is retained'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF TG_OP='INSERT' THEN
    IF NEW.current_version<>1 OR NOT pp_listing_profile_actor_allowed(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only a current owner or operator may create a listing profile'; END IF;
  ELSE
    IF (NEW.id,NEW.workspace_id,NEW.create_request_key,NEW.create_fingerprint,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.create_request_key,OLD.create_fingerprint,OLD.actor_id,OLD.actor_name,OLD.created_at) OR NEW.current_version<>OLD.current_version+1 THEN RAISE EXCEPTION 'Profile identity is retained and revisions advance one version'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_profiles_guard BEFORE INSERT OR UPDATE OR DELETE ON listing_profiles FOR EACH ROW EXECUTE FUNCTION pp_listing_profile_guard();

CREATE FUNCTION pp_listing_profile_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Listing profile versions are immutable'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_listing_profile_actor_allowed(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only a current owner or operator may revise a listing profile'; END IF;
  IF NOT EXISTS(SELECT 1 FROM listing_profiles p WHERE p.id=NEW.profile_id AND p.workspace_id=NEW.workspace_id AND p.current_version=NEW.number AND p.name=NEW.name) OR (NEW.number>1 AND NOT EXISTS(SELECT 1 FROM listing_profile_versions v WHERE v.profile_id=NEW.profile_id AND v.workspace_id=NEW.workspace_id AND v.number=NEW.number-1)) THEN RAISE EXCEPTION 'The exact current profile revision and its preceding version are required'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_profile_versions_guard BEFORE INSERT OR UPDATE OR DELETE ON listing_profile_versions FOR EACH ROW EXECUTE FUNCTION pp_listing_profile_version_guard();
CREATE FUNCTION pp_listing_profile_current_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM listing_profiles p JOIN listing_profile_versions v ON v.profile_id=p.id AND v.workspace_id=p.workspace_id AND v.number=p.current_version AND v.name=p.name WHERE p.id=NEW.id AND p.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'A profile must retain its exact current immutable version'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER listing_profiles_current_guard AFTER INSERT OR UPDATE ON listing_profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pp_listing_profile_current_guard();

CREATE FUNCTION pp_listing_profile_application_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE field text; selected jsonb; proposed jsonb; stored jsonb;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Listing profile application evidence is immutable'; END IF;
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT pp_listing_profile_actor_allowed(NEW.workspace_id,NEW.actor_id) THEN RAISE EXCEPTION 'Only a current owner or operator may apply a listing profile'; END IF;
  IF jsonb_typeof(NEW.fields)<>'array' OR jsonb_array_length(NEW.fields) NOT BETWEEN 1 AND 5 OR jsonb_typeof(NEW.before)<>'object' OR jsonb_typeof(NEW.after)<>'object' THEN RAISE EXCEPTION 'Record a nonempty explicit field selection and its before and after values'; END IF;
  IF (SELECT count(DISTINCT val#>>'{}') FROM jsonb_array_elements(NEW.fields) AS entries(val))<>jsonb_array_length(NEW.fields) OR (SELECT count(*) FROM jsonb_object_keys(NEW.before))<>jsonb_array_length(NEW.fields) OR (SELECT count(*) FROM jsonb_object_keys(NEW.after))<>jsonb_array_length(NEW.fields) OR NOT pp_listing_profile_fields_valid(NEW.after) THEN RAISE EXCEPTION 'Record each selected reusable field once'; END IF;
  SELECT v.fields INTO proposed FROM listing_profile_versions v JOIN listing_profiles p ON p.id=v.profile_id AND p.workspace_id=v.workspace_id AND p.current_version=v.number WHERE v.id=NEW.version_id AND v.profile_id=NEW.profile_id AND v.workspace_id=NEW.workspace_id;
  SELECT jsonb_build_object('description',e.description,'tags',e.tags,'channel',e.channel,'market',e.market,'currency',e.currency) INTO stored FROM listing_editor_states e JOIN listings l ON l.id=e.listing_id AND l.workspace_id=e.workspace_id WHERE e.listing_id=NEW.listing_id AND e.workspace_id=NEW.workspace_id AND e.version=NEW.editor_version AND e.actor_id=NEW.actor_id AND e.actor_name=NEW.actor_name AND e.updated_at=NEW.created_at AND l.status='draft';
  IF proposed IS NULL OR stored IS NULL THEN RAISE EXCEPTION 'Apply the current profile to the exact current authorised draft version'; END IF;
  FOR selected IN SELECT val FROM jsonb_array_elements(NEW.fields) AS entries(val) LOOP
    field:=selected#>>'{}';
    IF jsonb_typeof(selected)<>'string' OR field NOT IN ('description','tags','channel','market','currency') OR NOT (NEW.before ? field) OR NOT (NEW.after ? field) OR NOT (proposed ? field) OR NEW.after->field IS DISTINCT FROM proposed->field OR NEW.after->field IS DISTINCT FROM stored->field OR NEW.before->field IS NOT DISTINCT FROM NEW.after->field OR proposed->field='""'::jsonb OR proposed->field='[]'::jsonb THEN RAISE EXCEPTION 'Only explicitly selected nonblank changed profile values may be applied'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_profile_applications_guard BEFORE INSERT OR UPDATE OR DELETE ON listing_profile_applications FOR EACH ROW EXECUTE FUNCTION pp_listing_profile_application_guard();

-- A historical PP020 link can exist beside a previously saved sparse editor.
-- A selective copy/settings apply keeps that raw protected identity unchanged;
-- PP024 reads still infer the same retained product and exact old variants.
CREATE OR REPLACE FUNCTION pp_listing_editor_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;
BEGIN
  PERFORM id FROM workspaces WHERE id=NEW.workspace_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM listings WHERE id=NEW.listing_id AND workspace_id=NEW.workspace_id AND status='draft') THEN RAISE EXCEPTION 'Edit a saved draft in its original workspace'; END IF;
  IF NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id=NEW.actor_id LEFT JOIN workspace_memberships m ON m.workspace_id=w.id AND m.user_id=actor.id WHERE w.id=NEW.workspace_id AND actor."emailVerified" AND NOT COALESCE(actor.banned,false) AND ((actor.id=w.owner_id AND actor.role='seller') OR (m.role='operator' AND actor.role IN ('seller','admin')))) THEN RAISE EXCEPTION 'Only a current owner or operator may change a draft'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.listing_id,NEW.workspace_id,NEW.create_request_key,NEW.create_fingerprint,NEW.created_at) IS DISTINCT FROM (OLD.listing_id,OLD.workspace_id,OLD.create_request_key,OLD.create_fingerprint,OLD.created_at) OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Draft editor identity is retained and content advances one version'; END IF;
  IF NOT pp_listing_editor_content_valid(NEW.tags,NEW.variants) THEN RAISE EXCEPTION 'Use valid local draft tags and exact variant selections'; END IF;
  IF EXISTS(SELECT 1 FROM product_listing_links WHERE workspace_id=NEW.workspace_id AND listing_id=NEW.listing_id AND product_id IS DISTINCT FROM NEW.product_id) AND (TG_OP<>'UPDATE' OR NOT (NEW.product_id IS NULL AND OLD.product_id IS NULL AND NEW.shop_id IS NOT DISTINCT FROM OLD.shop_id AND NEW.media_pack_version_id IS NOT DISTINCT FROM OLD.media_pack_version_id AND NEW.variants=OLD.variants)) THEN RAISE EXCEPTION 'Historical catalogue links retain their product; create another draft for another product'; END IF;
  IF NEW.media_pack_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM media_pack_versions v JOIN media_packs p ON p.id=v.pack_id AND p.workspace_id=v.workspace_id WHERE v.id=NEW.media_pack_version_id AND v.workspace_id=NEW.workspace_id AND p.listing_id=NEW.listing_id) THEN RAISE EXCEPTION 'Choose an approved gallery belonging to this exact workspace listing'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.variants) LOOP
    IF NOT EXISTS(SELECT 1 FROM product_variants v WHERE v.id::text=item->>'variantId' AND v.product_id=NEW.product_id AND v.workspace_id=NEW.workspace_id) THEN RAISE EXCEPTION 'A selected variant belongs to this workspace product'; END IF;
    IF item->'pricingVersionId'<>'null'::jsonb AND NOT EXISTS(SELECT 1 FROM pricing_versions v JOIN pricing_profiles p ON p.id=v.profile_id AND p.workspace_id=v.workspace_id WHERE v.id::text=item->>'pricingVersionId' AND v.workspace_id=NEW.workspace_id AND p.product_id=NEW.product_id AND p.variant_id::text=item->>'variantId') THEN RAISE EXCEPTION 'An approved source price belongs to the exact selected workspace variant'; END IF;
  END LOOP;
  RETURN NEW;
END $$;

COMMIT;
