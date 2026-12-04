BEGIN;
CREATE TABLE seo_research (
 id UUID PRIMARY KEY,workspace_id TEXT NOT NULL,listing_id TEXT NOT NULL,phrase VARCHAR(200) NOT NULL,intent VARCHAR(2000) NOT NULL,source VARCHAR(1000) NOT NULL,source_url VARCHAR(2048),checked_at VARCHAR(10),search_volume INTEGER,rank INTEGER,metric_source VARCHAR(1000),request_key UUID NOT NULL,fingerprint VARCHAR(64) NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT seo_research_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT seo_research_listing_id_workspace_id_fkey FOREIGN KEY(listing_id,workspace_id) REFERENCES listings(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT seo_research_metrics CHECK((search_volume IS NULL OR search_volume>=0) AND(rank IS NULL OR rank>0) AND((search_volume IS NULL AND rank IS NULL) OR COALESCE(length(trim(metric_source)),0)>0))
);
CREATE UNIQUE INDEX seo_research_request_key ON seo_research(workspace_id,request_key);
CREATE INDEX seo_research_listing_idx ON seo_research(workspace_id,listing_id,created_at);
CREATE TABLE seo_suggestions (
 id UUID PRIMARY KEY,workspace_id TEXT NOT NULL,listing_id TEXT NOT NULL,fields JSONB NOT NULL,source JSONB NOT NULL,context_fingerprint VARCHAR(64) NOT NULL,proposed JSONB,status VARCHAR(16) NOT NULL,attempts INTEGER NOT NULL DEFAULT 1,attempt_key UUID NOT NULL,lease_expires_at TIMESTAMPTZ(6) NOT NULL,error VARCHAR(1000),provider_name VARCHAR(100) NOT NULL,model VARCHAR(200) NOT NULL,request_key UUID NOT NULL,fingerprint VARCHAR(64) NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT seo_suggestions_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT seo_suggestions_listing_id_workspace_id_fkey FOREIGN KEY(listing_id,workspace_id) REFERENCES listings(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT seo_suggestions_status CHECK(status IN('generating','completed','failed') AND attempts>0 AND(status<>'completed' OR proposed IS NOT NULL))
);
CREATE UNIQUE INDEX seo_suggestions_scope_key ON seo_suggestions(id,workspace_id);
CREATE UNIQUE INDEX seo_suggestions_request_key ON seo_suggestions(workspace_id,request_key);
CREATE INDEX seo_suggestions_listing_idx ON seo_suggestions(workspace_id,listing_id,created_at);
CREATE TABLE seo_copy_reviews (
 sequence SERIAL NOT NULL,id UUID PRIMARY KEY,workspace_id TEXT NOT NULL,suggestion_id UUID NOT NULL,snapshot JSONB NOT NULL,fingerprint VARCHAR(64) NOT NULL,request_key UUID NOT NULL,request_fingerprint VARCHAR(64) NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT seo_copy_reviews_suggestion_id_workspace_id_fkey FOREIGN KEY(suggestion_id,workspace_id) REFERENCES seo_suggestions(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX seo_copy_reviews_request_key ON seo_copy_reviews(workspace_id,request_key);
CREATE INDEX seo_copy_reviews_history_idx ON seo_copy_reviews(workspace_id,suggestion_id,created_at);
CREATE TABLE seo_copy_applications (
 id UUID PRIMARY KEY,workspace_id TEXT NOT NULL,suggestion_id UUID NOT NULL,review_id UUID NOT NULL,fields JSONB NOT NULL,before JSONB NOT NULL,after JSONB NOT NULL,request_key UUID NOT NULL,fingerprint VARCHAR(64) NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT seo_copy_applications_suggestion_id_workspace_id_fkey FOREIGN KEY(suggestion_id,workspace_id) REFERENCES seo_suggestions(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX seo_copy_applications_request_key ON seo_copy_applications(workspace_id,request_key);
CREATE INDEX seo_copy_applications_history_idx ON seo_copy_applications(workspace_id,suggestion_id,created_at);
CREATE TABLE seo_copy_events (
 id UUID PRIMARY KEY,workspace_id TEXT NOT NULL,suggestion_id UUID NOT NULL,action VARCHAR(40) NOT NULL,details JSONB NOT NULL,request_key UUID,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT seo_copy_events_suggestion_id_workspace_id_fkey FOREIGN KEY(suggestion_id,workspace_id) REFERENCES seo_suggestions(id,workspace_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX seo_copy_events_request_key ON seo_copy_events(workspace_id,request_key);
CREATE INDEX seo_copy_events_history_idx ON seo_copy_events(workspace_id,suggestion_id,created_at);
CREATE FUNCTION pp_seo_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'SEO research, reviews and decisions are immutable; record a new review.' USING ERRCODE='23514';END$$;
CREATE TRIGGER seo_research_immutable BEFORE UPDATE OR DELETE ON seo_research FOR EACH ROW EXECUTE FUNCTION pp_seo_immutable();
CREATE TRIGGER seo_copy_reviews_immutable BEFORE UPDATE OR DELETE ON seo_copy_reviews FOR EACH ROW EXECUTE FUNCTION pp_seo_immutable();
CREATE TRIGGER seo_copy_applications_immutable BEFORE UPDATE OR DELETE ON seo_copy_applications FOR EACH ROW EXECUTE FUNCTION pp_seo_immutable();
CREATE TRIGGER seo_copy_events_immutable BEFORE UPDATE OR DELETE ON seo_copy_events FOR EACH ROW EXECUTE FUNCTION pp_seo_immutable();
CREATE FUNCTION pp_seo_suggestion_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'SEO generation history cannot be deleted';END IF;
 IF ROW(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.fields,NEW.source,NEW.context_fingerprint,NEW.provider_name,NEW.model,NEW.request_key,NEW.fingerprint,NEW.actor_id,NEW.actor_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.fields,OLD.source,OLD.context_fingerprint,OLD.provider_name,OLD.model,OLD.request_key,OLD.fingerprint,OLD.actor_id,OLD.actor_name,OLD.created_at) OR OLD.status='completed' THEN RAISE EXCEPTION 'Completed proposals and generation sources are immutable';END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER seo_suggestions_immutable BEFORE UPDATE OR DELETE ON seo_suggestions FOR EACH ROW EXECUTE FUNCTION pp_seo_suggestion_immutable();
COMMIT;
