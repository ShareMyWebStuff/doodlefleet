CREATE TABLE portfolio_operator_grants (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, user_name TEXT NOT NULL, can_publish BOOLEAN NOT NULL DEFAULT false, reason VARCHAR(2000) NOT NULL, granted_by_id TEXT NOT NULL, granted_by_name TEXT NOT NULL,
 expires_at TIMESTAMPTZ(6) NOT NULL, revoked_at TIMESTAMPTZ(6), revoked_by_id TEXT, request_key UUID NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_operator_grants_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_operator_grants_expiry_check CHECK(expires_at>created_at AND (revoked_at IS NULL OR revoked_by_id IS NOT NULL))
);
CREATE UNIQUE INDEX portfolio_operator_grants_request_key ON portfolio_operator_grants(workspace_id,request_key);
CREATE INDEX portfolio_operator_grants_actor_idx ON portfolio_operator_grants(workspace_id,user_id,expires_at);
CREATE TABLE portfolio_examples (
 id UUID PRIMARY KEY, public_id UUID NOT NULL, workspace_id TEXT NOT NULL, current_version INTEGER NOT NULL DEFAULT 1, active_publication_id UUID, withdrawn_at TIMESTAMPTZ(6), created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_examples_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_examples_version_check CHECK(current_version>0 AND (withdrawn_at IS NULL OR active_publication_id IS NULL))
);
CREATE UNIQUE INDEX portfolio_examples_public_id_key ON portfolio_examples(public_id);
CREATE UNIQUE INDEX portfolio_examples_scope_key ON portfolio_examples(id,workspace_id);
CREATE INDEX portfolio_examples_workspace_idx ON portfolio_examples(workspace_id,updated_at,id);
CREATE TABLE portfolio_versions (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, example_id UUID NOT NULL, number INTEGER NOT NULL, public_title VARCHAR(200) NOT NULL, caption VARCHAR(4000) NOT NULL, alt_text VARCHAR(500) NOT NULL, service VARCHAR(24) NOT NULL, channel VARCHAR(24) NOT NULL, claim VARCHAR(16) NOT NULL,
 source JSONB NOT NULL, display JSONB NOT NULL, evidence JSONB NOT NULL, fingerprint VARCHAR(64) NOT NULL, change_summary VARCHAR(2000) NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_versions_example_id_workspace_id_fkey FOREIGN KEY(example_id,workspace_id) REFERENCES portfolio_examples(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_versions_fields_check CHECK(number>0 AND length(public_title)>0 AND length(caption)>0 AND length(alt_text)>0 AND service IN('plan','design','shops','listings','promotion','operations') AND channel IN('etsy','ebay','shopify') AND claim IN('example','rehearsal','live') AND fingerprint ~ '^[0-9a-f]{64}$'),
 CONSTRAINT portfolio_versions_display_check CHECK(source->>'workspaceId'=workspace_id AND display->>'key' LIKE 'portfolio-displays/'||workspace_id||'/'||id::text||'/%' AND display->>'contentType'='image/png' AND (display->>'width')::integer BETWEEN 1 AND 1600 AND (display->>'height')::integer BETWEEN 1 AND 1600 AND (display->>'byteSize')::integer BETWEEN 1 AND 8388608 AND display->>'sha256' ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX portfolio_versions_number_key ON portfolio_versions(example_id,number);
CREATE UNIQUE INDEX portfolio_versions_scope_key ON portfolio_versions(id,example_id,workspace_id);
CREATE TABLE portfolio_consents (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, example_id UUID NOT NULL, version_id UUID NOT NULL, fingerprint VARCHAR(64) NOT NULL, public_use_confirmed BOOLEAN NOT NULL, rights_reference VARCHAR(2000) NOT NULL, consent_scope VARCHAR(4000) NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
 expires_at TIMESTAMPTZ(6), withdrawn_at TIMESTAMPTZ(6), withdrawn_by_id TEXT, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_consents_example_id_workspace_id_fkey FOREIGN KEY(example_id,workspace_id) REFERENCES portfolio_examples(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_consents_version_id_example_id_workspace_id_fkey FOREIGN KEY(version_id,example_id,workspace_id) REFERENCES portfolio_versions(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_consents_fields_check CHECK(public_use_confirmed=true AND length(rights_reference)>0 AND length(consent_scope)>0 AND (expires_at IS NULL OR expires_at>created_at) AND (withdrawn_at IS NULL OR withdrawn_by_id IS NOT NULL))
);
CREATE UNIQUE INDEX portfolio_consents_version_id_key ON portfolio_consents(version_id);
CREATE UNIQUE INDEX portfolio_consents_version_scope_key ON portfolio_consents(version_id,example_id,workspace_id);
CREATE UNIQUE INDEX portfolio_consents_scope_key ON portfolio_consents(id,example_id,workspace_id);
CREATE TABLE portfolio_decisions (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, example_id UUID NOT NULL, version_id UUID NOT NULL, consent_id UUID, fingerprint VARCHAR(64) NOT NULL, decision VARCHAR(24) NOT NULL, reason VARCHAR(2000) NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_decisions_example_id_workspace_id_fkey FOREIGN KEY(example_id,workspace_id) REFERENCES portfolio_examples(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_decisions_version_id_example_id_workspace_id_fkey FOREIGN KEY(version_id,example_id,workspace_id) REFERENCES portfolio_versions(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_decisions_consent_id_example_id_workspace_id_fkey FOREIGN KEY(consent_id,example_id,workspace_id) REFERENCES portfolio_consents(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_decisions_fields_check CHECK((decision='approved' AND consent_id IS NOT NULL) OR (decision='changes_requested' AND length(reason)>0))
);
CREATE UNIQUE INDEX portfolio_decisions_version_id_key ON portfolio_decisions(version_id);
CREATE UNIQUE INDEX portfolio_decisions_version_scope_key ON portfolio_decisions(version_id,example_id,workspace_id);
CREATE UNIQUE INDEX portfolio_decisions_scope_key ON portfolio_decisions(id,example_id,workspace_id);
CREATE TABLE portfolio_publications (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, example_id UUID NOT NULL, version_id UUID NOT NULL, consent_id UUID NOT NULL, decision_id UUID NOT NULL, fingerprint VARCHAR(64) NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_publications_example_id_workspace_id_fkey FOREIGN KEY(example_id,workspace_id) REFERENCES portfolio_examples(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_publications_version_id_example_id_workspace_id_fkey FOREIGN KEY(version_id,example_id,workspace_id) REFERENCES portfolio_versions(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_publications_consent_id_example_id_workspace_id_fkey FOREIGN KEY(consent_id,example_id,workspace_id) REFERENCES portfolio_consents(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT portfolio_publications_decision_id_example_id_workspace_id_fkey FOREIGN KEY(decision_id,example_id,workspace_id) REFERENCES portfolio_decisions(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX portfolio_publications_scope_key ON portfolio_publications(id,example_id,workspace_id);
CREATE INDEX portfolio_publications_history_idx ON portfolio_publications(example_id,created_at);
ALTER TABLE portfolio_examples ADD CONSTRAINT portfolio_examples_active_publication_id_id_workspace_id_fkey FOREIGN KEY(active_publication_id,id,workspace_id) REFERENCES portfolio_publications(id,example_id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION;
CREATE TABLE portfolio_events (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, example_id UUID, action VARCHAR(40) NOT NULL, version INTEGER, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, request_key UUID NOT NULL, request_fingerprint VARCHAR(64) NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT portfolio_events_example_id_workspace_id_fkey FOREIGN KEY(example_id,workspace_id) REFERENCES portfolio_examples(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX portfolio_events_request_key ON portfolio_events(workspace_id,request_key);
CREATE INDEX portfolio_events_history_idx ON portfolio_events(workspace_id,example_id,created_at);
CREATE FUNCTION pp_portfolio_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Portfolio versions, decisions, publications and events retain exact evidence'; END $$;
CREATE TRIGGER portfolio_versions_immutable BEFORE UPDATE OR DELETE ON portfolio_versions FOR EACH ROW EXECUTE FUNCTION pp_portfolio_immutable();
CREATE TRIGGER portfolio_decisions_immutable BEFORE UPDATE OR DELETE ON portfolio_decisions FOR EACH ROW EXECUTE FUNCTION pp_portfolio_immutable();
CREATE TRIGGER portfolio_publications_immutable BEFORE UPDATE OR DELETE ON portfolio_publications FOR EACH ROW EXECUTE FUNCTION pp_portfolio_immutable();
CREATE TRIGGER portfolio_events_immutable BEFORE UPDATE OR DELETE ON portfolio_events FOR EACH ROW EXECUTE FUNCTION pp_portfolio_immutable();
CREATE FUNCTION pp_portfolio_consent_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Merchant portfolio consent retains its history'; END IF;
 IF TG_OP='UPDATE' THEN
  IF ROW(NEW.id,NEW.workspace_id,NEW.example_id,NEW.version_id,NEW.fingerprint,NEW.public_use_confirmed,NEW.rights_reference,NEW.consent_scope,NEW.actor_id,NEW.actor_name,NEW.expires_at,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.example_id,OLD.version_id,OLD.fingerprint,OLD.public_use_confirmed,OLD.rights_reference,OLD.consent_scope,OLD.actor_id,OLD.actor_name,OLD.expires_at,OLD.created_at) OR OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL THEN RAISE EXCEPTION 'Consent can only be withdrawn once; revised scope needs a new version'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM portfolio_versions v JOIN portfolio_examples e ON e.id=v.example_id AND e.workspace_id=v.workspace_id JOIN workspaces w ON w.id=v.workspace_id JOIN "user" u ON u.id=w.owner_id WHERE v.id=NEW.version_id AND v.workspace_id=NEW.workspace_id AND e.current_version=v.number AND v.fingerprint=NEW.fingerprint AND NEW.actor_id=w.owner_id AND u.role='seller' AND u."emailVerified"=true AND u.banned IS NOT TRUE) THEN RAISE EXCEPTION 'Only the verified merchant owner can consent to the exact current portfolio version'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portfolio_consents_guard BEFORE INSERT OR UPDATE OR DELETE ON portfolio_consents FOR EACH ROW EXECUTE FUNCTION pp_portfolio_consent_guard();
CREATE FUNCTION pp_portfolio_decision_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM portfolio_versions v JOIN portfolio_examples e ON e.id=v.example_id AND e.workspace_id=v.workspace_id JOIN workspaces w ON w.id=v.workspace_id JOIN "user" u ON u.id=w.owner_id WHERE v.id=NEW.version_id AND v.workspace_id=NEW.workspace_id AND v.fingerprint=NEW.fingerprint AND e.current_version=v.number AND NEW.actor_id=w.owner_id AND u.role='seller' AND u."emailVerified"=true AND u.banned IS NOT TRUE) THEN RAISE EXCEPTION 'Only the current merchant owner can decide this exact version'; END IF;
 IF NEW.decision='approved' AND NOT EXISTS(SELECT 1 FROM portfolio_consents c WHERE c.id=NEW.consent_id AND c.version_id=NEW.version_id AND c.workspace_id=NEW.workspace_id AND c.fingerprint=NEW.fingerprint AND c.withdrawn_at IS NULL AND(c.expires_at IS NULL OR c.expires_at>NEW.created_at)) THEN RAISE EXCEPTION 'Approval requires exact active public-use consent'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portfolio_decisions_guard BEFORE INSERT ON portfolio_decisions FOR EACH ROW EXECUTE FUNCTION pp_portfolio_decision_guard();
CREATE FUNCTION pp_portfolio_publication_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM portfolio_versions v JOIN portfolio_examples e ON e.id=v.example_id AND e.workspace_id=v.workspace_id JOIN portfolio_consents c ON c.id=NEW.consent_id AND c.version_id=v.id AND c.example_id=e.id AND c.workspace_id=v.workspace_id JOIN portfolio_decisions d ON d.id=NEW.decision_id AND d.version_id=v.id AND d.consent_id=c.id AND d.workspace_id=v.workspace_id JOIN workspaces w ON w.id=e.workspace_id JOIN "user" u ON u.id=NEW.actor_id WHERE v.id=NEW.version_id AND v.workspace_id=NEW.workspace_id AND v.number=e.current_version AND v.fingerprint=NEW.fingerprint AND c.fingerprint=v.fingerprint AND c.withdrawn_at IS NULL AND(c.expires_at IS NULL OR c.expires_at>NEW.created_at) AND d.decision='approved' AND d.fingerprint=v.fingerprint AND u."emailVerified"=true AND u.banned IS NOT TRUE AND ((w.owner_id=u.id AND u.role='seller') OR (u.role IN('seller','admin') AND EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=u.id AND m.role='operator') AND EXISTS(SELECT 1 FROM portfolio_operator_grants g WHERE g.workspace_id=w.id AND g.user_id=u.id AND g.can_publish=true AND g.revoked_at IS NULL AND g.expires_at>NEW.created_at)))) THEN RAISE EXCEPTION 'Publication requires current scope, exact merchant consent and approval'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portfolio_publications_guard BEFORE INSERT ON portfolio_publications FOR EACH ROW EXECUTE FUNCTION pp_portfolio_publication_guard();
CREATE FUNCTION pp_portfolio_example_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Portfolio examples retain consent and decision history'; END IF;
 IF ROW(NEW.id,NEW.public_id,NEW.workspace_id,NEW.created_by_id,NEW.created_by_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.public_id,OLD.workspace_id,OLD.created_by_id,OLD.created_by_name,OLD.created_at) OR NEW.current_version NOT IN(OLD.current_version,OLD.current_version+1) THEN RAISE EXCEPTION 'Portfolio identity is retained and versions advance in order'; END IF;
 IF NEW.active_publication_id IS DISTINCT FROM OLD.active_publication_id AND NEW.active_publication_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portfolio_publications p JOIN portfolio_versions v ON v.id=p.version_id AND v.workspace_id=p.workspace_id JOIN portfolio_consents c ON c.id=p.consent_id AND c.workspace_id=p.workspace_id WHERE p.id=NEW.active_publication_id AND p.example_id=NEW.id AND p.workspace_id=NEW.workspace_id AND v.number=NEW.current_version AND c.withdrawn_at IS NULL AND(c.expires_at IS NULL OR c.expires_at>p.created_at)) THEN RAISE EXCEPTION 'The active public image must be the approved current publication'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portfolio_examples_guard BEFORE UPDATE OR DELETE ON portfolio_examples FOR EACH ROW EXECUTE FUNCTION pp_portfolio_example_guard();
CREATE FUNCTION pp_portfolio_grant_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Portfolio grant decisions retain their history'; END IF;
 IF TG_OP='UPDATE' AND(ROW(NEW.id,NEW.workspace_id,NEW.user_id,NEW.user_name,NEW.can_publish,NEW.reason,NEW.granted_by_id,NEW.granted_by_name,NEW.expires_at,NEW.request_key,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.user_id,OLD.user_name,OLD.can_publish,OLD.reason,OLD.granted_by_id,OLD.granted_by_name,OLD.expires_at,OLD.request_key,OLD.created_at) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL) THEN RAISE EXCEPTION 'Portfolio grants can only be revoked once'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portfolio_operator_grants_guard BEFORE UPDATE OR DELETE ON portfolio_operator_grants FOR EACH ROW EXECUTE FUNCTION pp_portfolio_grant_guard();
