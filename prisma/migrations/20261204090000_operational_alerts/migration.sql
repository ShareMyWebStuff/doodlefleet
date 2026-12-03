ALTER TABLE "workspaces" ADD COLUMN "operational_alerts_checked_at" TIMESTAMPTZ(6);
CREATE INDEX "operational_alerts_scan_idx" ON "workspaces"("operational_alerts_checked_at","id");

CREATE TABLE "operational_alerts" (
 "id" UUID NOT NULL, "workspace_id" TEXT NOT NULL, "source_key" VARCHAR(400) NOT NULL,
 "type" VARCHAR(32) NOT NULL, "subject_type" VARCHAR(48) NOT NULL, "subject_id" VARCHAR(200) NOT NULL,
 "source_version" VARCHAR(200), "source" JSONB NOT NULL, "status" VARCHAR(16) NOT NULL DEFAULT 'open',
 "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "resolved_at" TIMESTAMPTZ(6),
 CONSTRAINT "operational_alerts_pkey" PRIMARY KEY("id"),
 CONSTRAINT "operational_alerts_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "operational_alerts_type_check" CHECK("type" IN ('render_failed','sync_failed','connection_expired','approval_overdue','fulfilment_hold')),
 CONSTRAINT "operational_alerts_status_check" CHECK(("status"='open' AND "resolved_at" IS NULL) OR ("status"='resolved' AND "resolved_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "operational_alerts_scope_key" ON "operational_alerts"("id","workspace_id");
CREATE UNIQUE INDEX "operational_alerts_one_open_key" ON "operational_alerts"("workspace_id","source_key") WHERE "status"='open';
CREATE INDEX "operational_alerts_queue_idx" ON "operational_alerts"("workspace_id","status","opened_at");

CREATE TABLE "operational_alert_preferences" (
 "id" UUID NOT NULL, "workspace_id" TEXT NOT NULL, "user_id" TEXT NOT NULL,
 "type" VARCHAR(32) NOT NULL, "channel" VARCHAR(16) NOT NULL DEFAULT 'email', "enabled" BOOLEAN NOT NULL DEFAULT false,
 "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "operational_alert_preferences_pkey" PRIMARY KEY("id"),
 CONSTRAINT "operational_alert_preferences_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "operational_alert_preferences_type_check" CHECK("type" IN ('render_failed','sync_failed','connection_expired','approval_overdue','fulfilment_hold')),
 CONSTRAINT "operational_alert_preferences_channel_check" CHECK("channel"='email')
);
CREATE UNIQUE INDEX "operational_alert_preferences_scope_key" ON "operational_alert_preferences"("workspace_id","user_id","type","channel");

CREATE TABLE "operational_alert_deliveries" (
 "id" UUID NOT NULL, "workspace_id" TEXT NOT NULL, "alert_id" UUID NOT NULL,
 "recipient_id" TEXT NOT NULL, "channel" VARCHAR(16) NOT NULL DEFAULT 'email', "status" VARCHAR(16) NOT NULL DEFAULT 'queued',
 "attempts" INTEGER NOT NULL DEFAULT 0, "lease_id" UUID, "lease_expires_at" TIMESTAMPTZ(6),
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "last_attempt_at" TIMESTAMPTZ(6), "sent_at" TIMESTAMPTZ(6), "outcome" VARCHAR(240),
 CONSTRAINT "operational_alert_deliveries_pkey" PRIMARY KEY("id"),
 CONSTRAINT "operational_alert_deliveries_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "operational_alert_deliveries_alert_id_workspace_id_fkey" FOREIGN KEY("alert_id","workspace_id") REFERENCES "operational_alerts"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "operational_alert_deliveries_status_check" CHECK("status" IN ('queued','sending','sent','failed','unknown','suppressed')),
 CONSTRAINT "operational_alert_deliveries_channel_check" CHECK("channel"='email'),
 CONSTRAINT "operational_alert_deliveries_attempts_check" CHECK("attempts" BETWEEN 0 AND 1)
);
CREATE UNIQUE INDEX "operational_alert_deliveries_once_key" ON "operational_alert_deliveries"("alert_id","recipient_id","channel");
CREATE INDEX "operational_alert_deliveries_queue_idx" ON "operational_alert_deliveries"("status","created_at");

CREATE FUNCTION peppypress_operational_alert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Operational alert evidence is retained'; END IF;
 IF current_setting('peppypress.alert_workspace',true) IS DISTINCT FROM NEW.workspace_id
    OR current_setting('peppypress.alert_worker',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'Use the scoped operational alert service'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.source_key,NEW.type,NEW.subject_type,NEW.subject_id,NEW.opened_at)
   IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.source_key,OLD.type,OLD.subject_type,OLD.subject_id,OLD.opened_at)
   THEN RAISE EXCEPTION 'Operational occurrence identity is immutable'; END IF;
  IF OLD.status='resolved' THEN RAISE EXCEPTION 'Resolved occurrence evidence is immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER operational_alert_guard BEFORE INSERT OR UPDATE OR DELETE ON operational_alerts FOR EACH ROW EXECUTE FUNCTION peppypress_operational_alert_guard();

CREATE FUNCTION peppypress_operational_preference_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_id TEXT;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain operational preference evidence'; END IF;
 actor_id:=current_setting('peppypress.alert_actor',true);
 IF current_setting('peppypress.alert_workspace',true) IS DISTINCT FROM NEW.workspace_id OR actor_id IS DISTINCT FROM NEW.user_id
 OR NOT EXISTS(SELECT 1 FROM "user" u WHERE u.id=actor_id AND u."emailVerified"=true AND u.banned=false AND u.role IN ('seller','admin'))
 OR NOT EXISTS(SELECT 1 FROM workspaces w WHERE w.id=NEW.workspace_id AND ((w.owner_id=actor_id AND EXISTS(SELECT 1 FROM "user" u WHERE u.id=actor_id AND u.role='seller')) OR EXISTS(SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=w.id AND m.user_id=actor_id AND m.role IN ('operator','reviewer'))))
 THEN RAISE EXCEPTION 'Only the current workspace member may change their notification preferences'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.workspace_id,NEW.user_id,NEW.type,NEW.channel) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.user_id,OLD.type,OLD.channel)
 THEN RAISE EXCEPTION 'Operational preference identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER operational_preference_guard BEFORE INSERT OR UPDATE OR DELETE ON operational_alert_preferences FOR EACH ROW EXECUTE FUNCTION peppypress_operational_preference_guard();

CREATE FUNCTION peppypress_operational_delivery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Operational delivery evidence is retained'; END IF;
 IF current_setting('peppypress.alert_workspace',true) IS DISTINCT FROM NEW.workspace_id OR current_setting('peppypress.alert_worker',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'Use the scoped operational notification worker'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.workspace_id,NEW.alert_id,NEW.recipient_id,NEW.channel,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.alert_id,OLD.recipient_id,OLD.channel,OLD.created_at)
  THEN RAISE EXCEPTION 'Operational notification identity is immutable'; END IF;
  IF OLD.status IN ('sent','failed','unknown','suppressed') THEN RAISE EXCEPTION 'Terminal delivery evidence is immutable'; END IF;
  IF NOT ((OLD.status='queued' AND NEW.status IN ('sending','suppressed')) OR (OLD.status='sending' AND NEW.status IN ('sent','failed','unknown','suppressed')))
  THEN RAISE EXCEPTION 'Use a single operational notification attempt'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER operational_delivery_guard BEFORE INSERT OR UPDATE OR DELETE ON operational_alert_deliveries FOR EACH ROW EXECUTE FUNCTION peppypress_operational_delivery_guard();
