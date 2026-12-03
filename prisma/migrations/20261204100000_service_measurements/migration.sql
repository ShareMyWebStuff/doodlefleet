CREATE TABLE "render_attempt_measurements" (
 "id" UUID NOT NULL, "workspace_id" TEXT NOT NULL, "render_id" UUID NOT NULL, "lease_id" UUID NOT NULL,
 "queued_at" TIMESTAMPTZ(6) NOT NULL, "eligible_at" TIMESTAMPTZ(6) NOT NULL,
 "started_at" TIMESTAMPTZ(6) NOT NULL, "finished_at" TIMESTAMPTZ(6), "outcome" VARCHAR(16) NOT NULL DEFAULT 'running',
 CONSTRAINT "render_attempt_measurements_pkey" PRIMARY KEY("id"),
 CONSTRAINT "render_attempt_measurements_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "render_attempt_measurements_render_id_workspace_id_fkey" FOREIGN KEY("render_id","workspace_id") REFERENCES "artwork_renders"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "render_attempt_measurements_clock_check" CHECK("queued_at"<="eligible_at" AND "eligible_at"<="started_at" AND ("finished_at" IS NULL OR "finished_at">="started_at")),
 CONSTRAINT "render_attempt_measurements_outcome_check" CHECK(("outcome"='running' AND "finished_at" IS NULL) OR ("outcome" IN ('completed','failed','abandoned') AND "finished_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "render_attempt_measurements_lease_key" ON "render_attempt_measurements"("render_id","lease_id");
CREATE INDEX "render_attempt_measurements_window_idx" ON "render_attempt_measurements"("workspace_id","started_at");
CREATE FUNCTION peppypress_render_measurement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Render measurement evidence is retained'; END IF;
 IF current_setting('peppypress.measurement_workspace',true) IS DISTINCT FROM NEW.workspace_id
    OR current_setting('peppypress.measurement_worker',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'Use the scoped render measurement boundary'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.outcome<>'running' OR (NEW.id,NEW.workspace_id,NEW.render_id,NEW.lease_id,NEW.queued_at,NEW.eligible_at,NEW.started_at)
   IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.render_id,OLD.lease_id,OLD.queued_at,OLD.eligible_at,OLD.started_at)
  THEN RAISE EXCEPTION 'Recorded render attempt evidence is immutable'; END IF;
  IF NEW.outcome NOT IN ('completed','failed','abandoned') THEN RAISE EXCEPTION 'Finish the current measurement once'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER render_measurement_guard BEFORE INSERT OR UPDATE OR DELETE ON render_attempt_measurements FOR EACH ROW EXECUTE FUNCTION peppypress_render_measurement_guard();
