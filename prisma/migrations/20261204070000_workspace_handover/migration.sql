BEGIN;
CREATE TABLE handover_grants (
 id uuid PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 user_id text NOT NULL,expires_at timestamptz(6) NOT NULL,revoked_at timestamptz(6),revoked_by_id text,
 granted_by_id text NOT NULL,granted_by_name text NOT NULL,reason varchar(2000) NOT NULL,request_key uuid NOT NULL,created_at timestamptz(6) NOT NULL DEFAULT now(),
 CONSTRAINT handover_grants_request_key UNIQUE(workspace_id,request_key),
 CHECK(expires_at>created_at AND length(btrim(reason))>0 AND (revoked_at IS NULL)=(revoked_by_id IS NULL))
);
CREATE INDEX handover_grants_access_idx ON handover_grants(workspace_id,user_id,expires_at);
CREATE TABLE handover_packages (
 id uuid PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 title varchar(200) NOT NULL,status varchar(20) NOT NULL DEFAULT 'ready',recipient_id text NOT NULL,recipient_name text NOT NULL,
 creator_id text NOT NULL,creator_name text NOT NULL,grant_id uuid,manifest jsonb NOT NULL,package_bytes bytea NOT NULL,
 sha256 varchar(64) NOT NULL,byte_size integer NOT NULL,token_hash varchar(64) NOT NULL UNIQUE,token_revoked_at timestamptz(6),expires_at timestamptz(6) NOT NULL,
 revision integer NOT NULL DEFAULT 1,last_link_request_key uuid NOT NULL,request_key uuid NOT NULL,fingerprint varchar(64) NOT NULL,created_at timestamptz(6) NOT NULL DEFAULT now(),
 CONSTRAINT handover_packages_scope_key UNIQUE(id,workspace_id),CONSTRAINT handover_packages_request_key UNIQUE(workspace_id,request_key),
 CHECK(status IN('ready','closing','closed') AND revision>0 AND length(btrim(title))>0 AND sha256~'^[a-f0-9]{64}$' AND token_hash~'^[a-f0-9]{64}$' AND fingerprint~'^[a-f0-9]{64}$'
 AND byte_size BETWEEN 1 AND 134217728 AND octet_length(package_bytes)=byte_size AND jsonb_typeof(manifest)='object' AND expires_at>created_at
 AND manifest->>'workspaceId'=workspace_id AND manifest->>'handoverId'=id::text AND manifest->>'recipientId'=recipient_id)
);
CREATE INDEX handover_packages_history_idx ON handover_packages(workspace_id,created_at);
CREATE TABLE handover_closures (
 id uuid PRIMARY KEY,workspace_id text NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 handover_id uuid NOT NULL UNIQUE,status varchar(16) NOT NULL DEFAULT 'closing',actor_id text NOT NULL,actor_name text NOT NULL,
 plan jsonb NOT NULL,fingerprint varchar(64) NOT NULL,request_key uuid NOT NULL,created_at timestamptz(6) NOT NULL DEFAULT now(),completed_at timestamptz(6),
 CONSTRAINT handover_closures_handover_scope_key UNIQUE(handover_id,workspace_id),CONSTRAINT handover_closures_scope_key UNIQUE(id,workspace_id),
 CONSTRAINT handover_closures_request_key UNIQUE(workspace_id,request_key),
 CONSTRAINT handover_closures_handover_id_workspace_id_fkey FOREIGN KEY(handover_id,workspace_id) REFERENCES handover_packages(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CHECK(status IN('closing','closed') AND (status='closed')=(completed_at IS NOT NULL) AND fingerprint~'^[a-f0-9]{64}$' AND jsonb_typeof(plan)='object')
);
CREATE TABLE handover_closure_steps (
 id uuid PRIMARY KEY,workspace_id text NOT NULL,closure_id uuid NOT NULL,kind varchar(20) NOT NULL,subject_id varchar(200) NOT NULL,
 status varchar(16) NOT NULL DEFAULT 'pending',attempts integer NOT NULL DEFAULT 0,error varchar(200),completed_at timestamptz(6),
 CONSTRAINT handover_closure_steps_identity_key UNIQUE(closure_id,kind,subject_id),
 CONSTRAINT handover_closure_steps_closure_id_workspace_id_fkey FOREIGN KEY(closure_id,workspace_id) REFERENCES handover_closures(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CHECK(kind IN('etsy','supplier','access','links') AND status IN('pending','completed','failed') AND attempts>=0 AND (status='completed')=(completed_at IS NOT NULL) AND (status='failed')=(error IS NOT NULL))
);
CREATE FUNCTION pp_handover_owner(wid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=wid AND w.owner_id=current_setting('peppypress.handover_actor',true) AND u.role='seller' AND u."emailVerified" AND NOT COALESCE(u.banned,false))
 AND current_setting('peppypress.handover_workspace',true)=wid;
$$;
CREATE FUNCTION pp_handover_authorised(wid text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT pp_handover_owner(wid) OR current_setting('peppypress.handover_workspace',true)=wid AND EXISTS(
 SELECT 1 FROM handover_grants g JOIN workspace_memberships m ON m.workspace_id=g.workspace_id AND m.user_id=g.user_id JOIN "user" u ON u.id=g.user_id
 WHERE g.workspace_id=wid AND g.user_id=current_setting('peppypress.handover_actor',true) AND g.revoked_at IS NULL AND g.expires_at>COALESCE(NULLIF(current_setting('peppypress.handover_now',true),''),now()::text)::timestamptz AND m.role='operator' AND u.role IN('seller','admin') AND u."emailVerified" AND NOT COALESCE(u.banned,false));
$$;
CREATE FUNCTION pp_handover_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NOT pp_handover_owner(NEW.workspace_id) THEN RAISE EXCEPTION 'The current workspace owner manages retained handover grants';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.granted_by_id IS DISTINCT FROM current_setting('peppypress.handover_actor',true) OR NEW.revoked_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM workspace_memberships m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=NEW.workspace_id AND m.user_id=NEW.user_id AND m.role='operator' AND u."emailVerified" AND NOT COALESCE(u.banned,false)) THEN RAISE EXCEPTION 'Choose a current verified workspace Operator';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by_id']) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id IS DISTINCT FROM current_setting('peppypress.handover_actor',true) THEN RAISE EXCEPTION 'Grant scope and original authority are immutable';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER handover_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON handover_grants FOR EACH ROW EXECUTE FUNCTION pp_handover_grant_guard();
CREATE FUNCTION pp_handover_package_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NOT pp_handover_authorised(NEW.workspace_id) THEN RAISE EXCEPTION 'Current explicit handover authority is required';END IF;
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT 1 FROM handover_closures WHERE workspace_id=NEW.workspace_id) OR NEW.creator_id IS DISTINCT FROM current_setting('peppypress.handover_actor',true) OR NEW.status<>'ready' OR NEW.revision<>1 OR NOT EXISTS(SELECT 1 FROM "user" u JOIN workspaces w ON w.id=NEW.workspace_id WHERE u.id=NEW.recipient_id AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND (w.owner_id=u.id AND u.role='seller' OR EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=u.id))) THEN RAISE EXCEPTION 'A named verified recipient and open workspace are required';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','token_hash','token_revoked_at','expires_at','last_link_request_key','revision']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','token_hash','token_revoked_at','expires_at','last_link_request_key','revision']) THEN RAISE EXCEPTION 'The exported package, recipient, exact manifest and checksum are immutable';END IF;
  IF OLD.status='closed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A closed handover is immutable';END IF;
  IF NEW.token_hash<>OLD.token_hash AND (NEW.status<>'ready' OR EXISTS(SELECT 1 FROM handover_closures WHERE workspace_id=NEW.workspace_id) OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'Closure expires links and prevents replacement capabilities';END IF;
  IF NEW.status<>OLD.status AND NOT EXISTS(SELECT 1 FROM handover_closures c WHERE c.workspace_id=NEW.workspace_id AND c.handover_id=NEW.id AND c.status=CASE WHEN NEW.status='closed' THEN 'closed' ELSE 'closing' END) THEN RAISE EXCEPTION 'Handover closure follows the retained revocation plan';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER handover_package_guard BEFORE INSERT OR UPDATE OR DELETE ON handover_packages FOR EACH ROW EXECUTE FUNCTION pp_handover_package_guard();
CREATE FUNCTION pp_handover_closure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NOT pp_handover_authorised(NEW.workspace_id) THEN RAISE EXCEPTION 'A closure retains its current authorised actor';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.actor_id IS DISTINCT FROM current_setting('peppypress.handover_actor',true) OR NEW.status<>'closing' OR NEW.plan->'preview'->>'handoverId'<>NEW.handover_id::text OR NEW.plan->'preview'->>'fingerprint'<>NEW.fingerprint OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.plan->'dispositions') item WHERE item->>'ownerId'<>(SELECT owner_id FROM workspaces WHERE id=NEW.workspace_id)) THEN RAISE EXCEPTION 'Review and retain the exact workspace closure and remaining work owner';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at']) OR OLD.status='closed' AND NEW IS DISTINCT FROM OLD OR NEW.status<>'closed' OR EXISTS(SELECT 1 FROM handover_closure_steps WHERE closure_id=NEW.id AND status<>'completed') THEN RAISE EXCEPTION 'Only one completed closure follows all confirmed steps';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER handover_closure_guard BEFORE INSERT OR UPDATE OR DELETE ON handover_closures FOR EACH ROW EXECUTE FUNCTION pp_handover_closure_guard();
CREATE FUNCTION pp_handover_step_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NOT pp_handover_authorised(NEW.workspace_id) THEN RAISE EXCEPTION 'Current closure authority is required';END IF;
 IF NOT EXISTS(SELECT 1 FROM handover_closures WHERE id=NEW.closure_id AND workspace_id=NEW.workspace_id AND status='closing') THEN RAISE EXCEPTION 'Only a retained closing plan can execute revocations';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.kind='etsy' AND NOT EXISTS(SELECT 1 FROM etsy_shop_connections WHERE workspace_id=NEW.workspace_id AND shop_id=NEW.subject_id) OR NEW.kind='supplier' AND NOT EXISTS(SELECT 1 FROM supplier_account_connections WHERE workspace_id=NEW.workspace_id AND id::text=NEW.subject_id) OR NEW.kind IN('links','access') AND NEW.subject_id<>NEW.workspace_id THEN RAISE EXCEPTION 'A revocation step belongs to this exact workspace';END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','attempts','error','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','attempts','error','completed_at']) OR OLD.status='completed' AND NEW IS DISTINCT FROM OLD OR NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1 THEN RAISE EXCEPTION 'Completed revocations cannot repeat or change their subject';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER handover_step_guard BEFORE INSERT OR UPDATE OR DELETE ON handover_closure_steps FOR EACH ROW EXECUTE FUNCTION pp_handover_step_guard();

-- A late OAuth/token refresh cannot restore locally disconnected credentials.
-- No provider revocation is called: another workspace may independently hold
-- consent to the same external account.
CREATE FUNCTION pp_handover_credentials_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM handover_closures WHERE workspace_id=NEW.workspace_id) THEN
  IF TG_TABLE_NAME='etsy_shop_connections' THEN
   IF NEW.status<>'disconnected' OR NEW.encrypted_tokens IS NOT NULL THEN RAISE EXCEPTION 'The service handover closed this workspace connection';END IF;
  ELSIF TG_TABLE_NAME='supplier_account_connections' THEN
   IF NEW.status<>'disconnected' OR NEW.encrypted_credential IS NOT NULL THEN RAISE EXCEPTION 'The service handover closed this workspace connection';END IF;
  END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER handover_etsy_credentials_guard BEFORE INSERT OR UPDATE ON etsy_shop_connections FOR EACH ROW EXECUTE FUNCTION pp_handover_credentials_guard();
CREATE TRIGGER handover_supplier_credentials_guard BEFORE INSERT OR UPDATE ON supplier_account_connections FOR EACH ROW EXECUTE FUNCTION pp_handover_credentials_guard();
COMMIT;
