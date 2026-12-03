BEGIN;

CREATE TABLE governance_retention_policies (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 data_class VARCHAR(40) NOT NULL, days INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 CONSTRAINT governance_retention_policy_scope_key UNIQUE(workspace_id,data_class),
 CONSTRAINT governance_retention_policies_values CHECK(days BETWEEN 1 AND 36500 AND revision>0 AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records'))
);
CREATE TABLE governance_retention_previews (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 data_class VARCHAR(40) NOT NULL, policy_days INTEGER NOT NULL, cutoff_at TIMESTAMPTZ(6) NOT NULL, candidates JSONB NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 CONSTRAINT governance_retention_previews_scope_key UNIQUE(id,workspace_id),
 CONSTRAINT governance_retention_previews_values CHECK(policy_days BETWEEN 1 AND 36500 AND jsonb_typeof(candidates)='array' AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records'))
);
CREATE INDEX governance_retention_previews_history_idx ON governance_retention_previews(workspace_id,created_at);
CREATE TABLE governance_retention_holds (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 data_class VARCHAR(40) NOT NULL, subject_id VARCHAR(200) NOT NULL, reason VARCHAR(2000) NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, released_at TIMESTAMPTZ(6), released_by_id TEXT, release_reason VARCHAR(2000), created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 CONSTRAINT governance_retention_holds_values CHECK(length(btrim(reason))>0 AND data_class IN('abandoned_artwork_uploads','artwork_versions','customer_cases','financial_records') AND
  (released_at IS NULL AND released_by_id IS NULL AND release_reason IS NULL OR released_at IS NOT NULL AND released_by_id IS NOT NULL AND length(btrim(release_reason))>0))
);
CREATE INDEX governance_retention_holds_subject_idx ON governance_retention_holds(workspace_id,data_class,subject_id);
CREATE TABLE governance_retention_deletions (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 preview_id UUID NOT NULL UNIQUE, status VARCHAR(16) NOT NULL DEFAULT 'pending', actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(), completed_at TIMESTAMPTZ(6),
 CONSTRAINT governance_retention_deletions_scope_key UNIQUE(id,workspace_id),
 CONSTRAINT governance_retention_deletions_preview_scope_key UNIQUE(preview_id,workspace_id),
 CONSTRAINT governance_retention_deletions_preview_fkey FOREIGN KEY(preview_id,workspace_id) REFERENCES governance_retention_previews(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT governance_retention_deletions_values CHECK(status IN('pending','completed','failed') AND (status='completed')=(completed_at IS NOT NULL))
);
CREATE INDEX governance_retention_deletions_history_idx ON governance_retention_deletions(workspace_id,created_at);
CREATE TABLE governance_retention_items (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 deletion_id UUID NOT NULL, subject_id VARCHAR(200) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', reason VARCHAR(2000) NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, completed_at TIMESTAMPTZ(6),
 CONSTRAINT governance_retention_items_subject_key UNIQUE(deletion_id,subject_id),
 CONSTRAINT governance_retention_items_deletion_fkey FOREIGN KEY(deletion_id,workspace_id) REFERENCES governance_retention_deletions(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT governance_retention_items_values CHECK(status IN('pending','deleted','held','failed') AND attempts>=0 AND length(btrim(reason))>0 AND (status<>'deleted' OR completed_at IS NOT NULL))
);
CREATE TABLE governance_retention_mutations (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 request_key UUID NOT NULL, action VARCHAR(40) NOT NULL, fingerprint VARCHAR(64) NOT NULL, result_id VARCHAR(200), created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
 CONSTRAINT governance_retention_mutations_request_key UNIQUE(workspace_id,request_key),
 CONSTRAINT governance_retention_mutations_values CHECK(fingerprint~'^[a-f0-9]{64}$' AND action IN('policy_saved','preview','hold','hold_released','delete'))
);

CREATE FUNCTION pp_retention_owner(wid TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id
 WHERE w.id=wid AND w.id=current_setting('peppypress.retention_workspace',true) AND u.id=current_setting('peppypress.retention_actor',true) AND u.role='seller' AND u."emailVerified"=true AND u.banned IS NOT TRUE)
$$;
CREATE FUNCTION pp_retention_subject(wid TEXT,kind TEXT,subject TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT CASE kind
 WHEN 'abandoned_artwork_uploads' THEN EXISTS(SELECT 1 FROM artwork_uploads WHERE workspace_id=wid AND id::text=subject)
 WHEN 'artwork_versions' THEN EXISTS(SELECT 1 FROM artwork_versions WHERE workspace_id=wid AND id::text=subject)
 WHEN 'customer_cases' THEN EXISTS(SELECT 1 FROM customer_cases WHERE workspace_id=wid AND id::text=subject)
 WHEN 'financial_records' THEN EXISTS(SELECT 1 FROM transaction_entries WHERE workspace_id=wid AND id::text=subject)
 ELSE false END
$$;

CREATE FUNCTION pp_retention_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE preview governance_retention_previews; deletion governance_retention_deletions; selected JSONB; actor TEXT;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retention decisions, previews and outcomes are retained';END IF;
 IF NOT pp_retention_owner(NEW.workspace_id) THEN RAISE EXCEPTION 'Current verified merchant owner authority is required for retention';END IF;
 actor:=current_setting('peppypress.retention_actor',true);
 IF TG_TABLE_NAME='governance_retention_policies' THEN
  IF NEW.actor_id<>actor THEN RAISE EXCEPTION 'Policy actor must match the authenticated owner';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['days','revision','actor_id','actor_name','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['days','revision','actor_id','actor_name','updated_at']) OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'A policy change creates the next retained revision';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_previews' THEN
  IF TG_OP<>'INSERT' OR NEW.actor_id<>actor OR NEW.cutoff_at>NEW.created_at OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.candidates) c WHERE NOT pp_retention_subject(NEW.workspace_id,NEW.data_class,c->>'subjectId') OR jsonb_typeof(c->'eligible')<>'boolean' OR jsonb_typeof(c->'reason')<>'string' OR (NEW.data_class<>'abandoned_artwork_uploads' AND c->>'eligible'='true')) THEN RAISE EXCEPTION 'Preview candidates are immutable and belong to the exact workspace data class';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_holds' THEN
  IF TG_OP='INSERT' THEN
   IF NEW.actor_id<>actor OR NEW.released_at IS NOT NULL OR NOT pp_retention_subject(NEW.workspace_id,NEW.data_class,NEW.subject_id) THEN RAISE EXCEPTION 'A named owner records a hold on an exact workspace subject';END IF;
  ELSE
   IF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR NEW.released_by_id<>actor OR (to_jsonb(NEW)-ARRAY['released_at','released_by_id','release_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['released_at','released_by_id','release_reason']) THEN RAISE EXCEPTION 'Hold reasons remain immutable; a separately attributed release is required';END IF;
  END IF;
 ELSIF TG_TABLE_NAME='governance_retention_deletions' THEN
  SELECT * INTO preview FROM governance_retention_previews WHERE id=NEW.preview_id AND workspace_id=NEW.workspace_id;
  IF preview.id IS NULL OR preview.data_class<>'abandoned_artwork_uploads' THEN RAISE EXCEPTION 'Only a retained exact-workspace staging preview can be confirmed';END IF;
  IF TG_OP='INSERT' AND (NEW.actor_id<>actor OR NEW.status<>'pending' OR NEW.completed_at IS NOT NULL) THEN RAISE EXCEPTION 'Deletion begins with an authenticated pending intent';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['status','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at']) OR OLD.status='completed' AND NEW IS DISTINCT FROM OLD) THEN RAISE EXCEPTION 'A completed deletion and its original attribution cannot be rewritten';END IF;
  IF NEW.status='completed' AND EXISTS(SELECT 1 FROM governance_retention_items WHERE deletion_id=NEW.id AND workspace_id=NEW.workspace_id AND status IN('pending','failed')) THEN RAISE EXCEPTION 'Unfinished items prevent a completed deletion';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_items' THEN
  SELECT * INTO deletion FROM governance_retention_deletions WHERE id=NEW.deletion_id AND workspace_id=NEW.workspace_id;
  SELECT * INTO preview FROM governance_retention_previews WHERE id=deletion.preview_id AND workspace_id=NEW.workspace_id;
  SELECT c INTO selected FROM jsonb_array_elements(preview.candidates) c WHERE c->>'subjectId'=NEW.subject_id LIMIT 1;
  IF deletion.id IS NULL OR selected IS NULL OR NOT pp_retention_subject(NEW.workspace_id,'abandoned_artwork_uploads',NEW.subject_id) THEN RAISE EXCEPTION 'A deletion item identifies one retained candidate from the same workspace';END IF;
  IF TG_OP='INSERT' AND (NEW.status NOT IN('pending','held') OR NEW.status='pending' AND selected->>'eligible'<>'true' OR NEW.attempts<>0) THEN RAISE EXCEPTION 'Only eligible preview candidates may begin a removal attempt';END IF;
  IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['status','reason','attempts','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','reason','attempts','completed_at']) OR OLD.status IN('deleted','held') AND NEW IS DISTINCT FROM OLD OR NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1) THEN RAISE EXCEPTION 'Completed removals and holds remain retained; retries cannot repeat terminal items';END IF;
  IF NEW.status='deleted' AND (NOT EXISTS(SELECT 1 FROM artwork_uploads u WHERE u.workspace_id=NEW.workspace_id AND u.id::text=NEW.subject_id AND u.status<>'completed' AND u.created_at<=preview.cutoff_at AND u.expires_at+interval '24 hours'<=(current_setting('peppypress.retention_now',true))::timestamptz AND (u.operation_expires_at IS NULL OR u.operation_expires_at<=(current_setting('peppypress.retention_now',true))::timestamptz)) OR EXISTS(SELECT 1 FROM governance_retention_holds WHERE workspace_id=NEW.workspace_id AND data_class='abandoned_artwork_uploads' AND subject_id=NEW.subject_id AND released_at IS NULL) OR EXISTS(SELECT 1 FROM artwork_versions WHERE workspace_id=NEW.workspace_id AND upload_id::text=NEW.subject_id)) THEN RAISE EXCEPTION 'Current holds and immutable master references prevent disposal';END IF;
 ELSIF TG_TABLE_NAME='governance_retention_mutations' THEN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Retention retry receipts are immutable';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER governance_retention_policies_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_policies FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();
CREATE TRIGGER governance_retention_previews_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_previews FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();
CREATE TRIGGER governance_retention_holds_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_holds FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();
CREATE TRIGGER governance_retention_deletions_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_deletions FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();
CREATE TRIGGER governance_retention_items_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_items FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();
CREATE TRIGGER governance_retention_mutations_guard BEFORE INSERT OR UPDATE OR DELETE ON governance_retention_mutations FOR EACH ROW EXECUTE FUNCTION pp_retention_guard();

COMMIT;
