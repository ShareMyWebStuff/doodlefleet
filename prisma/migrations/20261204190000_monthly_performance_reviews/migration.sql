CREATE TABLE performance_reviews (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, shop_id TEXT NOT NULL, month VARCHAR(7) NOT NULL, currency VARCHAR(3) NOT NULL DEFAULT '', time_zone VARCHAR(64) NOT NULL,
 source_cutoff TIMESTAMPTZ(6) NOT NULL, revision INTEGER NOT NULL DEFAULT 1, metrics JSONB NOT NULL, commentary JSONB NOT NULL, agreements JSONB NOT NULL, fingerprint VARCHAR(64) NOT NULL,
 last_shared_version INTEGER NOT NULL DEFAULT 0, created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, updated_by_id TEXT NOT NULL, updated_by_name TEXT NOT NULL,
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT performance_reviews_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT performance_reviews_shop_id_workspace_id_fkey FOREIGN KEY(shop_id,workspace_id) REFERENCES shops(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT performance_reviews_period_check CHECK(month ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' AND (currency='' OR currency ~ '^[A-Z]{3}$') AND revision>0 AND last_shared_version>=0 AND time_zone='Europe/London'),
 CONSTRAINT performance_reviews_cutoff_check CHECK(source_cutoff<=updated_at)
);
CREATE UNIQUE INDEX performance_reviews_scope_key ON performance_reviews(id,workspace_id);
CREATE UNIQUE INDEX performance_reviews_period_key ON performance_reviews(workspace_id,shop_id,month,currency);
CREATE INDEX performance_reviews_period_idx ON performance_reviews(workspace_id,shop_id,month);
CREATE TABLE performance_review_actions (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, review_id UUID NOT NULL, description VARCHAR(2000) NOT NULL, owner_id TEXT NOT NULL, owner_name TEXT NOT NULL, due_date DATE NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'open',
 created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, updated_by_id TEXT NOT NULL, updated_by_name TEXT NOT NULL,
 completed_at TIMESTAMPTZ(6), completed_by_id TEXT, completed_by_name TEXT, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT performance_review_actions_review_id_workspace_id_fkey FOREIGN KEY(review_id,workspace_id) REFERENCES performance_reviews(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT performance_review_actions_status_check CHECK(status IN('open','in_progress','completed') AND ((status='completed' AND completed_at IS NOT NULL AND completed_by_id IS NOT NULL AND completed_by_name IS NOT NULL) OR (status<>'completed' AND completed_at IS NULL AND completed_by_id IS NULL AND completed_by_name IS NULL)))
);
CREATE UNIQUE INDEX performance_review_actions_scope_key ON performance_review_actions(id,workspace_id);
CREATE INDEX performance_review_actions_work_idx ON performance_review_actions(workspace_id,review_id,status,due_date);
CREATE TABLE performance_review_versions (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, review_id UUID NOT NULL, number INTEGER NOT NULL, draft_revision INTEGER NOT NULL, source_cutoff TIMESTAMPTZ(6) NOT NULL, snapshot JSONB NOT NULL, fingerprint VARCHAR(64) NOT NULL,
 shared_by_id TEXT NOT NULL, shared_by_name TEXT NOT NULL, shared_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT performance_review_versions_review_id_workspace_id_fkey FOREIGN KEY(review_id,workspace_id) REFERENCES performance_reviews(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT performance_review_versions_number_check CHECK(number>0 AND draft_revision>0 AND source_cutoff<=shared_at)
);
CREATE UNIQUE INDEX performance_review_versions_scope_key ON performance_review_versions(id,workspace_id);
CREATE UNIQUE INDEX performance_review_versions_number_key ON performance_review_versions(review_id,number);
CREATE UNIQUE INDEX performance_review_versions_revision_key ON performance_review_versions(review_id,draft_revision);
CREATE TABLE performance_review_events (
 id UUID PRIMARY KEY, workspace_id TEXT NOT NULL, review_id UUID NOT NULL, action VARCHAR(40) NOT NULL, revision INTEGER NOT NULL, request_key UUID NOT NULL, request_fingerprint VARCHAR(64) NOT NULL, fingerprint VARCHAR(64) NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, details JSONB NOT NULL, created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT performance_review_events_review_id_workspace_id_fkey FOREIGN KEY(review_id,workspace_id) REFERENCES performance_reviews(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT performance_review_events_revision_check CHECK(revision>0)
);
CREATE UNIQUE INDEX performance_review_events_request_key ON performance_review_events(workspace_id,request_key);
CREATE INDEX performance_review_events_history_idx ON performance_review_events(workspace_id,review_id,created_at);
CREATE FUNCTION pp_performance_review_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Shared monthly reports and their event evidence are immutable'; END $$;
CREATE TRIGGER performance_review_versions_immutable BEFORE UPDATE OR DELETE ON performance_review_versions FOR EACH ROW EXECUTE FUNCTION pp_performance_review_immutable();
CREATE TRIGGER performance_review_events_immutable BEFORE UPDATE OR DELETE ON performance_review_events FOR EACH ROW EXECUTE FUNCTION pp_performance_review_immutable();
CREATE FUNCTION pp_performance_review_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Monthly review records retain their shared history'; END IF;
 IF ROW(NEW.id,NEW.workspace_id,NEW.shop_id,NEW.month,NEW.currency,NEW.time_zone,NEW.created_by_id,NEW.created_by_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.shop_id,OLD.month,OLD.currency,OLD.time_zone,OLD.created_by_id,OLD.created_by_name,OLD.created_at) THEN RAISE EXCEPTION 'Monthly review scope and creation evidence are retained'; END IF;
 IF NEW.revision NOT IN(OLD.revision,OLD.revision+1) OR NEW.last_shared_version NOT IN(OLD.last_shared_version,OLD.last_shared_version+1) OR NEW.source_cutoff<OLD.source_cutoff THEN RAISE EXCEPTION 'Monthly review revisions and source cut-offs advance in order'; END IF;
 IF ROW(NEW.metrics,NEW.commentary,NEW.agreements,NEW.source_cutoff,NEW.fingerprint) IS DISTINCT FROM ROW(OLD.metrics,OLD.commentary,OLD.agreements,OLD.source_cutoff,OLD.fingerprint) AND NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Changed monthly review content requires a fresh revision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER performance_reviews_guard BEFORE UPDATE OR DELETE ON performance_reviews FOR EACH ROW EXECUTE FUNCTION pp_performance_review_guard();
CREATE FUNCTION pp_performance_action_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Agreed review actions retain their history'; END IF;
 IF ROW(NEW.id,NEW.workspace_id,NEW.review_id,NEW.created_by_id,NEW.created_by_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.review_id,OLD.created_by_id,OLD.created_by_name,OLD.created_at) THEN RAISE EXCEPTION 'Review action identity and creation evidence are retained'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER performance_review_actions_guard BEFORE UPDATE OR DELETE ON performance_review_actions FOR EACH ROW EXECUTE FUNCTION pp_performance_action_guard();
