BEGIN;
-- CreateTable
CREATE TABLE "supplier_account_connections" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" VARCHAR(20) NOT NULL DEFAULT 'printshrimp',
    "account_reference" VARCHAR(200) NOT NULL,
    "encrypted_credential" TEXT,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "permissions" JSONB NOT NULL DEFAULT '[]',
    "capabilities" JSONB,
    "provider_funding" JSONB NOT NULL DEFAULT '{"status":"unverified","reason":"unsupported"}',
    "last_successful_check" TIMESTAMPTZ(6),
    "last_check_at" TIMESTAMPTZ(6),
    "check_outcome" VARCHAR(32),
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "last_connect_request_key" UUID,
    "last_connect_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_account_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_shop_fulfilment" (
    "shop_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "connection_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "settings_version" INTEGER NOT NULL DEFAULT 1,
    "submission_owner" VARCHAR(200) NOT NULL DEFAULT '',
    "payment_owner" VARCHAR(200) NOT NULL DEFAULT '',
    "payment_mode" VARCHAR(20) NOT NULL DEFAULT 'unconfigured',
    "fallback_owner_id" TEXT,
    "submission_route" VARCHAR(20) NOT NULL DEFAULT 'unknown',
    "direct_forwarding" VARCHAR(20) NOT NULL DEFAULT 'unknown',
    "routing_confirmation" JSONB,
    "funding_resolution" JSONB,
    "last_mutation_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_shop_fulfilment_pkey" PRIMARY KEY ("shop_id")
);

-- CreateTable
CREATE TABLE "supplier_connection_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "shop_id" TEXT,
    "connection_id" UUID,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_connection_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_accounts_workspace_provider_key" ON "supplier_account_connections"("workspace_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_accounts_scope_key" ON "supplier_account_connections"("id", "workspace_id");

-- CreateIndex
CREATE INDEX "supplier_shop_fulfilment_account_idx" ON "supplier_shop_fulfilment"("workspace_id", "connection_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_shop_fulfilment_scope_key" ON "supplier_shop_fulfilment"("shop_id", "workspace_id");

-- CreateIndex
CREATE INDEX "supplier_connection_events_workspace_created_idx" ON "supplier_connection_events"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "supplier_account_connections" ADD CONSTRAINT "supplier_account_connections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_shop_fulfilment" ADD CONSTRAINT "supplier_shop_fulfilment_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_shop_fulfilment" ADD CONSTRAINT "supplier_shop_fulfilment_connection_id_workspace_id_fkey" FOREIGN KEY ("connection_id", "workspace_id") REFERENCES "supplier_account_connections"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_connection_events" ADD CONSTRAINT "supplier_connection_events_shop_id_workspace_id_fkey" FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_connection_events" ADD CONSTRAINT "supplier_connection_events_connection_id_workspace_id_fkey" FOREIGN KEY ("connection_id", "workspace_id") REFERENCES "supplier_account_connections"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- A reference is a merchant assertion, not supplier account identity proof.
ALTER TABLE supplier_account_connections ADD CONSTRAINT supplier_accounts_values_check CHECK (
  provider='printshrimp' AND length(btrim(account_reference)) BETWEEN 1 AND 200 AND account_reference !~* 'psk_live_' AND generation>0
  AND status IN ('pending','connected','reconnect_required','disconnected')
  AND jsonb_typeof(permissions)='array' AND jsonb_array_length(permissions)<=10
  AND (capabilities IS NULL OR jsonb_typeof(capabilities)='object')
  AND jsonb_typeof(provider_funding)='object' AND COALESCE(
    (provider_funding->>'status'='unverified' AND provider_funding->>'reason'='unsupported')
    OR (provider_funding->>'status'='confirmed' AND provider_funding->>'reason'='verified_by_provider')
    OR (provider_funding->>'status'='failed' AND provider_funding->>'reason' IN ('insufficient_funds','payment_unavailable')), false)
  AND (encrypted_credential IS NULL OR encrypted_credential LIKE 'ps1.%')
  AND ((operation_id IS NULL)=(operation_expires_at IS NULL))
  AND (status<>'connected' OR (encrypted_credential IS NOT NULL AND last_successful_check IS NOT NULL))
  AND (last_connect_fingerprint IS NULL OR last_connect_fingerprint ~ '^[0-9a-f]{64}$')
);
ALTER TABLE supplier_shop_fulfilment ADD CONSTRAINT supplier_shop_fulfilment_values_check CHECK (
  version>0 AND settings_version>0 AND settings_version<=version
  AND payment_mode IN ('unconfigured','wallet','manual')
  AND submission_route IN ('unknown','etsy_direct','peppypress','manual')
  AND direct_forwarding IN ('unknown','active','inactive','conflicting')
  AND submission_owner !~* 'psk_live_' AND payment_owner !~* 'psk_live_'
  AND last_mutation_hash ~ '^[0-9a-f]{64}$'
  AND (routing_confirmation IS NULL OR jsonb_typeof(routing_confirmation)='object')
  AND (funding_resolution IS NULL OR jsonb_typeof(funding_resolution)='object')
);
ALTER TABLE supplier_connection_events ADD CONSTRAINT supplier_connection_events_values_check CHECK (
  length(actor_id)>0 AND length(actor_name)>0 AND jsonb_typeof(details)='object'
  AND event IN ('connect_started','connected','check_started','check_passed','check_failed','disconnected','settings_saved','routing_confirmed','funding_recorded')
  AND NOT details ?| ARRAY['apiKey','credential','encryptedCredential','authorization','token','headers','rawResponse']
  AND details::text !~* 'psk_live_'
);

CREATE FUNCTION pp_supplier_connection_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Supplier ownership and check history is retained immutable evidence'; END $$;
CREATE TRIGGER supplier_connection_events_immutable BEFORE UPDATE OR DELETE ON supplier_connection_events FOR EACH ROW EXECUTE FUNCTION pp_supplier_connection_event_immutable();

CREATE FUNCTION pp_supplier_fulfilment_configuration_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier fulfilment ownership and history are retained'; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.shop_id,NEW.workspace_id,NEW.created_at) IS DISTINCT FROM (OLD.shop_id,OLD.workspace_id,OLD.created_at) OR NEW.version<>OLD.version+1 OR NEW.settings_version NOT IN (OLD.settings_version,OLD.settings_version+1) THEN RAISE EXCEPTION 'Supplier shop settings advance one revision within their original workspace'; END IF;
    IF (NEW.connection_id,NEW.submission_owner,NEW.payment_owner,NEW.payment_mode,NEW.fallback_owner_id,NEW.submission_route,NEW.direct_forwarding) IS DISTINCT FROM (OLD.connection_id,OLD.submission_owner,OLD.payment_owner,OLD.payment_mode,OLD.fallback_owner_id,OLD.submission_route,OLD.direct_forwarding) AND NEW.settings_version<>OLD.settings_version+1 THEN RAISE EXCEPTION 'Changed supplier settings require a fresh settings revision'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_shop_fulfilment_guard BEFORE UPDATE OR DELETE ON supplier_shop_fulfilment FOR EACH ROW EXECUTE FUNCTION pp_supplier_fulfilment_configuration_guard();

CREATE FUNCTION pp_supplier_account_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Supplier connection history is retained; disconnect the credential'; END IF;
  IF (NEW.id,NEW.workspace_id,NEW.provider,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.provider,OLD.created_at) OR NEW.generation NOT IN (OLD.generation,OLD.generation+1) THEN RAISE EXCEPTION 'Supplier connection identity is workspace-scoped and credential generations advance once'; END IF;
  IF NEW.encrypted_credential IS DISTINCT FROM OLD.encrypted_credential AND NEW.generation<>OLD.generation+1 THEN RAISE EXCEPTION 'Replacing or disconnecting a credential invalidates prior routing and funding confirmations'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_account_identity_guard BEFORE UPDATE OR DELETE ON supplier_account_connections FOR EACH ROW EXECUTE FUNCTION pp_supplier_account_identity_guard();

COMMIT;

