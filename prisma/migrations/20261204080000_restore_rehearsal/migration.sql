BEGIN;
-- Only the isolated target receives this marker. Historical queues and
-- encrypted credentials stay intact for comparison but cannot be used.
CREATE TABLE restore_isolation (
 id integer PRIMARY KEY DEFAULT 1 CHECK(id=1), workspace_id text NOT NULL,
 backup_id uuid NOT NULL, created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE FUNCTION pp_restore_isolation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'An isolated rehearsal marker is operator-controlled and immutable';END $$;
CREATE TRIGGER restore_isolation_guard BEFORE INSERT OR UPDATE OR DELETE ON restore_isolation FOR EACH ROW EXECUTE FUNCTION pp_restore_isolation_guard();
CREATE TABLE workspace_restore_rehearsals (
 id uuid PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 actor_id text NOT NULL, actor_name text NOT NULL, backup_id uuid NOT NULL, manifest_sha256 varchar(64) NOT NULL,
 outcome varchar(16) NOT NULL CHECK(outcome IN('passed','failed')),
 counts jsonb NOT NULL, relationships jsonb NOT NULL, assets jsonb NOT NULL, mismatches jsonb NOT NULL,
 ran_at timestamptz(6) NOT NULL, completed_at timestamptz(6) NOT NULL,
 CHECK(manifest_sha256~'^[a-f0-9]{64}$' AND completed_at>=ran_at),
 CHECK(jsonb_typeof(counts)='object' AND jsonb_typeof(relationships)='object' AND jsonb_typeof(assets)='object' AND jsonb_typeof(mismatches)='array'),
 CHECK((outcome='passed')=(jsonb_array_length(mismatches)=0))
);
CREATE INDEX workspace_restore_rehearsals_history_idx ON workspace_restore_rehearsals(workspace_id,ran_at);
CREATE FUNCTION pp_restore_rehearsal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Restore rehearsal evidence is append-only';END IF;
 IF current_setting('peppypress.restore_actor',true) IS DISTINCT FROM NEW.actor_id
 OR current_setting('peppypress.restore_workspace',true) IS DISTINCT FROM NEW.workspace_id
 OR NOT EXISTS(SELECT 1 FROM workspaces w JOIN "user" u ON u.id=w.owner_id WHERE w.id=NEW.workspace_id AND u.id=NEW.actor_id AND u.role='seller' AND u."emailVerified" AND NOT COALESCE(u.banned,false) AND u.name=NEW.actor_name)
 THEN RAISE EXCEPTION 'The verified workspace owner records isolated restore evidence';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER restore_rehearsal_guard BEFORE INSERT OR UPDATE OR DELETE ON workspace_restore_rehearsals FOR EACH ROW EXECUTE FUNCTION pp_restore_rehearsal_guard();
COMMIT;
