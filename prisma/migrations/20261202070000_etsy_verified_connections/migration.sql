BEGIN;

-- PP-001 deliberately admitted pending metadata only. Provider-managed state
-- now has its own proof; generic CRUD still cannot set these new labels.
ALTER TABLE "marketplace_connections" DROP CONSTRAINT "marketplace_connections_status_check";
ALTER TABLE "marketplace_connections" ADD CONSTRAINT "marketplace_connections_status_check" CHECK ("status" IN ('pending','connected','reconnect_required','disconnected'));

-- CreateTable
CREATE TABLE "etsy_shop_connections" (
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "verified_shop_id" VARCHAR(80),
    "verified_shop_name" VARCHAR(200),
    "etsy_user_id" VARCHAR(80),
    "app_fingerprint" VARCHAR(64),
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "encrypted_tokens" TEXT,
    "credential_version" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "last_successful_check" TIMESTAMPTZ(6),
    "last_check_at" TIMESTAMPTZ(6),
    "check_outcome" VARCHAR(32),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_shop_connections_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "etsy_oauth_attempts" (
    "id" UUID NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "session_hash" VARCHAR(64) NOT NULL,
    "state_hash" VARCHAR(64) NOT NULL,
    "app_fingerprint" VARCHAR(64) NOT NULL,
    "encrypted_verifier" TEXT,
    "encrypted_candidate_tokens" TEXT,
    "generation" INTEGER NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "discovered_shop_id" VARCHAR(80),
    "discovered_shop_name" VARCHAR(200),
    "discovered_user_id" VARCHAR(80),
    "health_checked_at" TIMESTAMPTZ(6),
    "failure_reason" VARCHAR(32),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_oauth_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_connection_events" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_connection_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "etsy_shop_connections_connection_id_key" ON "etsy_shop_connections"("connection_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_connections_metadata_scope_key" ON "etsy_shop_connections"("connection_id", "shop_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_connections_shop_scope_key" ON "etsy_shop_connections"("shop_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "etsy_oauth_attempts_state_hash_key" ON "etsy_oauth_attempts"("state_hash");

-- CreateIndex
CREATE INDEX "etsy_attempts_shop_actor_status_idx" ON "etsy_oauth_attempts"("shop_id", "actor_id", "status");

-- CreateIndex
CREATE INDEX "etsy_events_shop_created_idx" ON "etsy_connection_events"("shop_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_connections_verified_scope_key" ON "marketplace_connections"("id", "shop_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_shop_connections_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_shop_connections_connection_id_shop_id_workspace_id_fkey" FOREIGN KEY ("connection_id", "shop_id", "workspace_id") REFERENCES "marketplace_connections"("id", "shop_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_oauth_attempts_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "etsy_connection_events" ADD CONSTRAINT "etsy_connection_events_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_status_check" CHECK ("status" IN ('pending','connected','reconnect_required','disconnected'));
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_versions_check" CHECK ("generation" >= 0 AND "credential_version" >= 0);
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_identity_check" CHECK (("verified_shop_id" IS NULL) = ("verified_shop_name" IS NULL) AND ("verified_shop_id" IS NULL) = ("etsy_user_id" IS NULL));
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_verified_check" CHECK ("status" <> 'connected' OR ("verified_shop_id" IS NOT NULL AND "verified_shop_name" IS NOT NULL AND "etsy_user_id" IS NOT NULL AND "connection_id" IS NOT NULL AND "encrypted_tokens" IS NOT NULL AND "last_successful_check" IS NOT NULL AND "app_fingerprint" IS NOT NULL));
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_paused_check" CHECK ("status" NOT IN ('reconnect_required','disconnected') OR "encrypted_tokens" IS NULL);
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_operation_check" CHECK (("operation_id" IS NULL) = ("operation_expires_at" IS NULL));
ALTER TABLE "etsy_shop_connections" ADD CONSTRAINT "etsy_connections_cipher_check" CHECK ("encrypted_tokens" IS NULL OR ("encrypted_tokens" LIKE 'v1.%' AND length("encrypted_tokens") <= 100000));
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_hash_check" CHECK ("state_hash" ~ '^[a-f0-9]{64}$' AND "session_hash" ~ '^[a-f0-9]{64}$' AND "app_fingerprint" ~ '^[a-f0-9]{64}$');
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_status_check" CHECK ("status" IN ('pending','processing','candidate','confirming','bound','failed','cancelled'));
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_expiry_check" CHECK ("expires_at" > "created_at" AND "generation" >= 1);
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_pending_check" CHECK ("status" <> 'pending' OR ("consumed_at" IS NULL AND "encrypted_verifier" IS NOT NULL));
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_candidate_check" CHECK ("status" NOT IN ('candidate','confirming') OR ("consumed_at" IS NOT NULL AND "encrypted_verifier" IS NULL AND "encrypted_candidate_tokens" IS NOT NULL AND "discovered_shop_id" IS NOT NULL AND "discovered_shop_name" IS NOT NULL AND "discovered_user_id" IS NOT NULL AND "health_checked_at" IS NOT NULL));
ALTER TABLE "etsy_oauth_attempts" ADD CONSTRAINT "etsy_attempts_terminal_check" CHECK ("status" NOT IN ('failed','cancelled','bound') OR ("encrypted_verifier" IS NULL AND "encrypted_candidate_tokens" IS NULL));

CREATE FUNCTION "guard_etsy_connection_scope"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.shop_id IS DISTINCT FROM OLD.shop_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
       (OLD.verified_shop_id IS NOT NULL AND NEW.verified_shop_id IS DISTINCT FROM OLD.verified_shop_id) OR
       (OLD.connection_id IS NOT NULL AND NEW.connection_id IS DISTINCT FROM OLD.connection_id) OR
       NEW.generation < OLD.generation OR NEW.credential_version < OLD.credential_version
    THEN RAISE EXCEPTION 'A verified Etsy shop binding cannot move or be replaced'; END IF;
  END IF;
  IF NEW.connection_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM marketplace_connections m WHERE m.id = NEW.connection_id AND m.shop_id = NEW.shop_id AND m.workspace_id = NEW.workspace_id AND m.external_shop_id = NEW.verified_shop_id AND lower(m.marketplace) = 'etsy')
  THEN RAISE EXCEPTION 'The Etsy proof must match its scoped metadata identity'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "etsy_connection_scope_immutable" BEFORE INSERT OR UPDATE ON "etsy_shop_connections" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_connection_scope"();

CREATE FUNCTION "guard_etsy_metadata_identity"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM etsy_shop_connections e WHERE e.connection_id = OLD.id) AND
     (NEW.id IS DISTINCT FROM OLD.id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.marketplace IS DISTINCT FROM OLD.marketplace OR NEW.external_shop_id IS DISTINCT FROM OLD.external_shop_id)
  THEN RAISE EXCEPTION 'Provider-verified Etsy metadata cannot be reassigned'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "etsy_metadata_identity_immutable" BEFORE UPDATE ON "marketplace_connections" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_metadata_identity"();

CREATE FUNCTION "guard_etsy_attempt_scope"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR NEW.actor_id IS DISTINCT FROM OLD.actor_id OR NEW.session_hash IS DISTINCT FROM OLD.session_hash OR NEW.state_hash IS DISTINCT FROM OLD.state_hash OR NEW.app_fingerprint IS DISTINCT FROM OLD.app_fingerprint OR NEW.generation IS DISTINCT FROM OLD.generation OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.created_at IS DISTINCT FROM OLD.created_at OR (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
  THEN RAISE EXCEPTION 'Etsy consent context and consumed state are immutable'; END IF;
  IF OLD.status IN ('failed','cancelled','bound') AND NEW IS DISTINCT FROM OLD
  THEN RAISE EXCEPTION 'Terminal Etsy consent attempts are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "etsy_attempt_scope_immutable" BEFORE UPDATE ON "etsy_oauth_attempts" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_attempt_scope"();

CREATE FUNCTION "guard_etsy_audit"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Etsy connection audit records are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "etsy_audit_immutable" BEFORE UPDATE ON "etsy_connection_events" FOR EACH ROW EXECUTE FUNCTION "guard_etsy_audit"();

COMMIT;

