BEGIN;
ALTER TABLE products ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'active', ADD COLUMN retired_at TIMESTAMPTZ(6);
ALTER TABLE products ADD CONSTRAINT products_lifecycle_check CHECK (status IN('active','archived') AND (status <> 'archived' OR retired_at IS NOT NULL));
ALTER TABLE artworks ADD COLUMN current_version_id UUID;
UPDATE artworks a SET current_version_id=(SELECT v.id FROM artwork_versions v WHERE v.artwork_id=a.id AND v.workspace_id=a.workspace_id ORDER BY v.number DESC LIMIT 1);
ALTER TABLE artworks ADD CONSTRAINT artworks_current_version_id_id_workspace_id_fkey FOREIGN KEY(current_version_id,id,workspace_id) REFERENCES artwork_versions(id,artwork_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE catalogue_impact_previews (
 id UUID NOT NULL, workspace_id TEXT NOT NULL, source_kind VARCHAR(24) NOT NULL, source_id VARCHAR(200) NOT NULL, operation VARCHAR(16) NOT NULL, replacement_id VARCHAR(200), snapshot JSONB NOT NULL, fingerprint VARCHAR(64) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'preview', request_key UUID NOT NULL, request_fingerprint VARCHAR(64) NOT NULL, confirmation_key UUID, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, confirmed_at TIMESTAMPTZ(6), cancelled_at TIMESTAMPTZ(6),
 CONSTRAINT catalogue_impact_previews_pkey PRIMARY KEY(id),
 CONSTRAINT catalogue_impact_previews_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT catalogue_impact_previews_status_check CHECK(status IN('preview','confirmed','cancelled')),
 CONSTRAINT catalogue_impact_previews_source_check CHECK(source_kind IN('artwork_version','template_version','supplier_option','product','variant')),
 CONSTRAINT catalogue_impact_previews_operation_check CHECK(operation IN('replace','archive','delete','retire','withdraw'))
);
CREATE UNIQUE INDEX catalogue_impact_previews_scope_key ON catalogue_impact_previews(id,workspace_id);
CREATE UNIQUE INDEX catalogue_impact_previews_request_key ON catalogue_impact_previews(workspace_id,request_key);
CREATE INDEX catalogue_impact_previews_source_idx ON catalogue_impact_previews(workspace_id,source_kind,source_id,created_at);
CREATE TABLE catalogue_impact_effects (
 id UUID NOT NULL, workspace_id TEXT NOT NULL, preview_id UUID NOT NULL, kind VARCHAR(32) NOT NULL, source_id VARCHAR(200) NOT NULL, status VARCHAR(32) NOT NULL DEFAULT 'queued', job_id UUID, result_id VARCHAR(200), reason VARCHAR(2000), href VARCHAR(1000), created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT catalogue_impact_effects_pkey PRIMARY KEY(id),
 CONSTRAINT catalogue_impact_effects_preview_id_workspace_id_fkey FOREIGN KEY(preview_id,workspace_id) REFERENCES catalogue_impact_previews(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX catalogue_impact_effects_work_key ON catalogue_impact_effects(preview_id,kind,source_id);
CREATE INDEX catalogue_impact_effects_preview_idx ON catalogue_impact_effects(workspace_id,preview_id);
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_source_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_source_check CHECK((kind='checklist' AND checklist_source_id IN('01.07','04.08','16.03')) OR(kind='approval' AND checklist_source_id='PP005') OR(kind='launch_checklist' AND checklist_source_id='PP030') OR(kind='order_hold' AND checklist_source_id='PP032') OR(kind='customer_case' AND checklist_source_id='PP036') OR(kind='catalogue_impact' AND checklist_source_id='PP050'));
ALTER TABLE workspace_tasks DROP CONSTRAINT workspace_tasks_related_record_check;
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK(kind IN('approval','order_hold','customer_case','catalogue_impact') OR listing_id IS NOT NULL);

-- An ordinary revision still requires rejection. Only a freshly rechecked,
-- source-scoped impact may append a replacement of approved media for review.
CREATE FUNCTION pp_catalogue_scene_replacement_allowed(wid TEXT, image UUID, previous_number INTEGER, replacement UUID, actor TEXT) RETURNS BOOLEAN LANGUAGE SQL STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM catalogue_impact_previews impact
  JOIN scene_revisions original ON original.image_id=image AND original.workspace_id=wid AND original.number=previous_number
  JOIN workspaces workspace ON workspace.id=wid
  JOIN "user" person ON person.id=actor
  WHERE impact.id::text=current_setting('peppypress.catalogue_impact',true)
   AND impact.workspace_id=wid AND impact.status='preview' AND impact.actor_id=actor
   AND impact.source_kind='template_version' AND impact.operation='replace'
   AND impact.source_id=original.template_version_id::text AND impact.replacement_id=replacement::text
   AND impact.snapshot->'work'->'sceneRevisionIds' ? original.id::text
   AND impact.fingerprint=impact.snapshot->>'fingerprint'
   AND person."emailVerified"=true AND person.banned IS NOT TRUE AND person.role IN('seller','admin')
   AND ((workspace.owner_id=actor AND person.role='seller') OR EXISTS(SELECT 1 FROM workspace_memberships member WHERE member.workspace_id=wid AND member.user_id=actor AND member.role='operator'))
 );
$$;

CREATE OR REPLACE FUNCTION pp_scene_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Ordered scene history is retained'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.current_revision <> 1 THEN RAISE EXCEPTION 'A scene starts at revision one'; END IF;
  ELSE
    IF ROW(NEW.id,NEW.batch_id,NEW.workspace_id,NEW.display_order,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.batch_id,OLD.workspace_id,OLD.display_order,OLD.created_at) THEN RAISE EXCEPTION 'Scene position and ownership are immutable'; END IF;
    IF NEW.current_revision <> OLD.current_revision + 1 OR (NOT EXISTS (SELECT 1 FROM scene_revisions r JOIN scene_decisions d ON d.revision_id = r.id AND d.workspace_id = r.workspace_id WHERE r.image_id = OLD.id AND r.number = OLD.current_revision AND d.decision = 'rejected') AND NOT EXISTS (SELECT 1 FROM scene_revisions next WHERE next.image_id=NEW.id AND next.workspace_id=NEW.workspace_id AND next.number=NEW.current_revision AND pp_catalogue_scene_replacement_allowed(NEW.workspace_id,NEW.id,OLD.current_revision,next.template_version_id,next.actor_id))) OR NOT EXISTS (SELECT 1 FROM scene_revisions r WHERE r.image_id = NEW.id AND r.workspace_id = NEW.workspace_id AND r.number = NEW.current_revision) THEN RAISE EXCEPTION 'A new scene revision replaces only its rejected predecessor'; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION pp_scene_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  openings jsonb;
  opening jsonb;
  assignment jsonb;
  ordinal bigint;
  paper_ratio double precision;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM scene_images i WHERE i.id = NEW.image_id AND i.batch_id = NEW.batch_id AND i.workspace_id = NEW.workspace_id AND ((NEW.number = 1 AND i.current_revision = 1) OR (NEW.number = i.current_revision + 1 AND (EXISTS (SELECT 1 FROM scene_revisions p JOIN scene_decisions d ON d.revision_id = p.id AND d.workspace_id = p.workspace_id WHERE p.image_id = i.id AND p.number = i.current_revision AND d.decision = 'rejected') OR pp_catalogue_scene_replacement_allowed(NEW.workspace_id,NEW.image_id,i.current_revision,NEW.template_version_id,NEW.actor_id))))) THEN RAISE EXCEPTION 'Scene revision must follow its own current rejected image'; END IF;
  SELECT v.openings INTO openings FROM mockup_template_versions v JOIN mockup_templates t ON t.id = v.template_id AND t.workspace_id = v.workspace_id WHERE v.id = NEW.template_version_id AND v.workspace_id = NEW.workspace_id AND t.archived_at IS NULL;
  IF openings IS NULL OR jsonb_array_length(openings) <> jsonb_array_length(NEW.settings->'assignments') THEN RAISE EXCEPTION 'Scene requires an active saved template and every opening'; END IF;
  IF NOT EXISTS (SELECT 1 FROM artwork_renders r JOIN render_job_items j ON j.render_id = r.id AND j.workspace_id = r.workspace_id WHERE r.id = NEW.render_id AND r.workspace_id = NEW.workspace_id AND j.job_id = NEW.job_id AND r.settings = NEW.settings AND r.settings_hash = NEW.settings_hash AND r.output_key LIKE 'scene-images/' || NEW.workspace_id || '/' || r.id::text || '/%') THEN RAISE EXCEPTION 'Scene revision must reference its own exact durable render and job'; END IF;
  FOR opening, ordinal IN SELECT value, ordinality FROM jsonb_array_elements(openings) WITH ORDINALITY LOOP
    assignment := (NEW.settings->'assignments')->(ordinal::integer - 1);
    IF assignment->>'openingId' IS DISTINCT FROM opening->>'id' THEN RAISE EXCEPTION 'Scene assignment order must match the saved opening order'; END IF;
    paper_ratio := CASE opening->'ratio'->>'family' WHEN 'ISO-A' THEN 1 / sqrt(2.0) WHEN '2:3' THEN 2.0/3 WHEN '3:4' THEN 3.0/4 WHEN '4:5' THEN 4.0/5 WHEN '11:14' THEN 11.0/14 WHEN '5:7' THEN 5.0/7 ELSE NULL END;
    IF opening->'ratio'->>'orientation' = 'landscape' THEN paper_ratio := 1 / paper_ratio; END IF;
    IF paper_ratio IS NULL OR NOT EXISTS (SELECT 1 FROM print_approvals p JOIN print_revisions v ON v.id = p.revision_id AND v.workspace_id = p.workspace_id JOIN artwork_renders r ON r.id = p.render_id AND r.workspace_id = p.workspace_id WHERE p.id::text = assignment->>'printApprovalId' AND p.workspace_id = NEW.workspace_id AND p.settings_hash = v.settings_hash AND r.status = 'completed' AND r.settings->>'kind' = 'print-full' AND r.output_sha256 = p.output_checksum AND r.output_width IS NOT NULL AND r.output_height IS NOT NULL AND r.output_width > 0 AND r.output_height > 0 AND r.output_byte_size IS NOT NULL AND r.output_byte_size > 0 AND abs((r.output_width::double precision / r.output_height) / paper_ratio - 1) <= 0.005 AND (ordinal <> 1 OR EXISTS (SELECT 1 FROM artwork_renders scene WHERE scene.id = NEW.render_id AND scene.input_version_id = r.input_version_id AND scene.artwork_id = r.artwork_id))) THEN RAISE EXCEPTION 'Each scene opening needs a same-workspace approved paper with matching ratio'; END IF;
  END LOOP;
  RETURN NEW;
END $$;


CREATE FUNCTION pp_catalogue_impact_history_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Catalogue impact history is retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'preview' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A terminal catalogue impact is immutable'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.source_kind,NEW.source_id,NEW.operation,NEW.replacement_id,NEW.request_key,NEW.request_fingerprint,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.source_kind,OLD.source_id,OLD.operation,OLD.replacement_id,OLD.request_key,OLD.request_fingerprint,OLD.actor_id,OLD.actor_name,OLD.created_at) THEN RAISE EXCEPTION 'Impact source, author and request identity are immutable'; END IF;
 END IF;
 IF NEW.snapshot->>'fingerprint' IS DISTINCT FROM NEW.fingerprint OR NEW.snapshot->'source'->>'id' IS DISTINCT FROM NEW.source_id OR NEW.snapshot->'source'->>'kind' IS DISTINCT FROM NEW.source_kind OR NEW.snapshot->>'operation' IS DISTINCT FROM NEW.operation THEN RAISE EXCEPTION 'Impact snapshot must match its exact persisted source'; END IF;
 IF NEW.status='confirmed' AND (NEW.confirmed_at IS NULL OR NEW.confirmation_key IS NULL) THEN RAISE EXCEPTION 'Confirmed impact requires its server time and request'; END IF;
 IF NEW.status='cancelled' AND NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'Cancelled impact requires its server time'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER catalogue_impact_previews_guard BEFORE INSERT OR UPDATE OR DELETE ON catalogue_impact_previews FOR EACH ROW EXECUTE FUNCTION pp_catalogue_impact_history_guard();
CREATE FUNCTION pp_catalogue_impact_effect_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Catalogue impact work identities are retained'; END $$;
CREATE TRIGGER catalogue_impact_effects_immutable BEFORE UPDATE OR DELETE ON catalogue_impact_effects FOR EACH ROW EXECUTE FUNCTION pp_catalogue_impact_effect_guard();

COMMIT;
