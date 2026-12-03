BEGIN;
CREATE TABLE "buyer_proof_view_grants" (
 "id" UUID NOT NULL, "workspace_id" TEXT NOT NULL, "line_id" UUID NOT NULL, "user_id" TEXT NOT NULL,
 "membership_created_at" TIMESTAMPTZ(6) NOT NULL, "membership_audit_id" TEXT,
 "expires_at" TIMESTAMPTZ(6) NOT NULL, "revoked_at" TIMESTAMPTZ(6),
 "granted_by_id" TEXT NOT NULL, "granted_by_name" TEXT NOT NULL, "revoked_by_id" TEXT,
 "reason" VARCHAR(2000) NOT NULL, "request_key" UUID NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "buyer_proof_view_grants_pkey" PRIMARY KEY("id"),
 CONSTRAINT "buyer_proof_view_grants_dates" CHECK("expires_at">"created_at" AND ("revoked_at" IS NULL OR "revoked_at">="created_at")),
 CONSTRAINT "buyer_proof_view_grants_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "buyer_proof_view_grants_line_id_workspace_id_fkey" FOREIGN KEY("line_id","workspace_id") REFERENCES "etsy_order_transactions"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "buyer_proof_view_grants_user_id_fkey" FOREIGN KEY("user_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "buyer_proof_view_grants_request_key" ON "buyer_proof_view_grants"("workspace_id","request_key");
CREATE INDEX "buyer_proof_view_grants_active_idx" ON "buyer_proof_view_grants"("workspace_id","user_id","expires_at");
CREATE TABLE "assigned_client_work_exports" (
 "id" UUID NOT NULL, "actor_id" TEXT NOT NULL, "request_key" UUID NOT NULL,
 "fingerprint" VARCHAR(64) NOT NULL, "filters" JSONB NOT NULL, "bindings" JSONB NOT NULL, "snapshot" JSONB NOT NULL,
 "expires_at" TIMESTAMPTZ(6) NOT NULL, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "assigned_client_work_exports_pkey" PRIMARY KEY("id"),
 CONSTRAINT "assigned_client_work_exports_dates" CHECK("expires_at">"created_at"),
 CONSTRAINT "assigned_client_work_exports_actor_id_fkey" FOREIGN KEY("actor_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "assigned_client_work_exports_request_key" ON "assigned_client_work_exports"("actor_id","request_key");
CREATE INDEX "assigned_client_work_exports_actor_date_idx" ON "assigned_client_work_exports"("actor_id","created_at");
CREATE FUNCTION pp_assigned_client_export_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Export snapshots are immutable; generate a new authorised export.' USING ERRCODE='23514';END$$;
CREATE TRIGGER assigned_client_work_exports_immutable BEFORE UPDATE OR DELETE ON assigned_client_work_exports FOR EACH ROW EXECUTE FUNCTION pp_assigned_client_export_immutable();
CREATE FUNCTION pp_buyer_proof_view_grant_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Proof view grants retain their revocation history';END IF;
 IF ROW(NEW.id,NEW.workspace_id,NEW.line_id,NEW.user_id,NEW.membership_created_at,NEW.membership_audit_id,NEW.expires_at,NEW.granted_by_id,NEW.granted_by_name,NEW.reason,NEW.request_key,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.line_id,OLD.user_id,OLD.membership_created_at,OLD.membership_audit_id,OLD.expires_at,OLD.granted_by_id,OLD.granted_by_name,OLD.reason,OLD.request_key,OLD.created_at) OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by_id IS NULL THEN RAISE EXCEPTION 'Proof view scope is immutable; revoke and create a new grant.';END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER buyer_proof_view_grants_immutable BEFORE UPDATE OR DELETE ON buyer_proof_view_grants FOR EACH ROW EXECUTE FUNCTION pp_buyer_proof_view_grant_immutable();
COMMIT;
