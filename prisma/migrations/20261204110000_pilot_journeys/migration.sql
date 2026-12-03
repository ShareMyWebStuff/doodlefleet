BEGIN;
CREATE TABLE "pilot_runs" (
 "id" UUID PRIMARY KEY, "workspace_id" TEXT NOT NULL, "pilot_id" UUID NOT NULL,
 "number" INTEGER NOT NULL CHECK ("number">0), "mode" VARCHAR(12) NOT NULL CHECK ("mode" IN ('rehearsal','live')),
 "spend_evidence_id" UUID, "actor_id" TEXT NOT NULL, "actor_name" TEXT NOT NULL,
 "request_key" UUID NOT NULL, "fingerprint" VARCHAR(64) NOT NULL, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "pilot_runs_scope_key" UNIQUE("id","workspace_id"),
 CONSTRAINT "pilot_runs_number_key" UNIQUE("pilot_id","number"),
 CONSTRAINT "pilot_runs_request_key" UNIQUE("workspace_id","request_key"),
 FOREIGN KEY("pilot_id","workspace_id") REFERENCES "launch_pilots"("id","workspace_id") ON DELETE NO ACTION,
 FOREIGN KEY("spend_evidence_id") REFERENCES "launch_evidence"("id") ON DELETE NO ACTION
);
CREATE TABLE "pilot_journeys" (
 "id" UUID PRIMARY KEY, "workspace_id" TEXT NOT NULL, "run_id" UUID NOT NULL,
 "kind" VARCHAR(16) NOT NULL CHECK ("kind" IN ('standard','personalised')), "line_id" UUID NOT NULL, "publication_job_id" UUID NOT NULL,
 "actor_id" TEXT NOT NULL, "actor_name" TEXT NOT NULL, "request_key" UUID NOT NULL, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "pilot_journeys_kind_key" UNIQUE("run_id","kind"), CONSTRAINT "pilot_journeys_line_key" UNIQUE("run_id","line_id"),
 CONSTRAINT "pilot_journeys_request_key" UNIQUE("workspace_id","request_key"),
 FOREIGN KEY("run_id","workspace_id") REFERENCES "pilot_runs"("id","workspace_id") ON DELETE NO ACTION,
 FOREIGN KEY("line_id","workspace_id") REFERENCES "etsy_order_transactions"("id","workspace_id") ON DELETE NO ACTION,
 FOREIGN KEY("publication_job_id","workspace_id") REFERENCES "etsy_publish_jobs"("id","workspace_id") ON DELETE NO ACTION
);
CREATE TABLE "pilot_scenario_observations" (
 "id" UUID PRIMARY KEY, "workspace_id" TEXT NOT NULL, "run_id" UUID NOT NULL,
 "scenario" VARCHAR(30) NOT NULL CHECK ("scenario" IN ('paid_replay','supplier_timeout','proof_correction','queued_cancellation')),
 "order_id" TEXT NOT NULL, "line_id" UUID, "prior_version_id" UUID,
 "result" VARCHAR(12) NOT NULL CHECK ("result" IN ('passed','blocked')), "observed" JSONB NOT NULL, "fingerprint" VARCHAR(64) NOT NULL,
 "owner_id" TEXT NOT NULL, "owner_name" TEXT NOT NULL, "next_action" VARCHAR(2000) NOT NULL,
 "actor_id" TEXT NOT NULL, "actor_name" TEXT NOT NULL, "request_key" UUID NOT NULL, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "pilot_scenario_observations_request_key" UNIQUE("workspace_id","request_key"),
 FOREIGN KEY("run_id","workspace_id") REFERENCES "pilot_runs"("id","workspace_id") ON DELETE NO ACTION,
 FOREIGN KEY("order_id","workspace_id") REFERENCES "orders"("id","workspace_id") ON DELETE NO ACTION,
 FOREIGN KEY("line_id","workspace_id") REFERENCES "etsy_order_transactions"("id","workspace_id") ON DELETE NO ACTION
);
CREATE INDEX "pilot_scenario_observations_latest_idx" ON "pilot_scenario_observations"("run_id","scenario","created_at");
CREATE TABLE "pilot_run_completions" (
 "id" UUID PRIMARY KEY, "workspace_id" TEXT NOT NULL, "run_id" UUID NOT NULL,
 "fingerprint" VARCHAR(64) NOT NULL, "snapshot" JSONB NOT NULL,
 "actor_id" TEXT NOT NULL, "actor_name" TEXT NOT NULL, "request_key" UUID NOT NULL, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "pilot_run_completions_fingerprint_key" UNIQUE("run_id","fingerprint"),
 CONSTRAINT "pilot_run_completions_request_key" UNIQUE("workspace_id","request_key"),
 FOREIGN KEY("run_id","workspace_id") REFERENCES "pilot_runs"("id","workspace_id") ON DELETE NO ACTION
);
CREATE TABLE "pilot_evidence_origins" (
 "id" UUID PRIMARY KEY, "workspace_id" TEXT NOT NULL, "shop_id" TEXT NOT NULL,
 "subject_kind" VARCHAR(40) NOT NULL, "subject_id" VARCHAR(200) NOT NULL, "source_version" VARCHAR(160) NOT NULL,
 "fingerprint" VARCHAR(64) NOT NULL CHECK ("fingerprint" ~ '^[a-f0-9]{64}$'),
 "origin" VARCHAR(12) NOT NULL CHECK ("origin" IN ('rehearsal','live','unknown')), "source" VARCHAR(80) NOT NULL,
 "external_shop_id" VARCHAR(80), "external_reference" VARCHAR(240), "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "pilot_evidence_origins_subject_key" UNIQUE("workspace_id","subject_kind","subject_id","source_version"),
 FOREIGN KEY("shop_id","workspace_id") REFERENCES "shops"("id","workspace_id") ON DELETE NO ACTION
);
CREATE INDEX "pilot_evidence_origins_scope_idx" ON "pilot_evidence_origins"("workspace_id","shop_id","subject_kind");
CREATE FUNCTION "pilot_evidence_immutable"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Pilot evidence, origin, mode and decisions are immutable; create a new observation or run.' USING ERRCODE='23514'; END $$;
CREATE TRIGGER "pilot_runs_immutable" BEFORE UPDATE OR DELETE ON "pilot_runs" FOR EACH ROW EXECUTE FUNCTION "pilot_evidence_immutable"();
CREATE TRIGGER "pilot_journeys_immutable" BEFORE UPDATE OR DELETE ON "pilot_journeys" FOR EACH ROW EXECUTE FUNCTION "pilot_evidence_immutable"();
CREATE TRIGGER "pilot_scenarios_immutable" BEFORE UPDATE OR DELETE ON "pilot_scenario_observations" FOR EACH ROW EXECUTE FUNCTION "pilot_evidence_immutable"();
CREATE TRIGGER "pilot_completions_immutable" BEFORE UPDATE OR DELETE ON "pilot_run_completions" FOR EACH ROW EXECUTE FUNCTION "pilot_evidence_immutable"();
CREATE TRIGGER "pilot_origins_immutable" BEFORE UPDATE OR DELETE ON "pilot_evidence_origins" FOR EACH ROW EXECUTE FUNCTION "pilot_evidence_immutable"();
COMMIT;
