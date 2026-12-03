BEGIN;
CREATE TABLE "bulk_listing_batches" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"mode" VARCHAR(16) NOT NULL,"scope" VARCHAR(16) NOT NULL,
 "filters" JSONB NOT NULL,"changes" JSONB NOT NULL,"fields" JSONB NOT NULL,"replace_overrides" BOOLEAN NOT NULL DEFAULT false,
 "fingerprint" VARCHAR(64) NOT NULL,"request_fingerprint" VARCHAR(64) NOT NULL,"request_key" UUID NOT NULL,
 "actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "bulk_listing_batches_pkey" PRIMARY KEY("id"),
 CONSTRAINT "bulk_listing_batches_mode" CHECK("mode" IN('local','etsy')),
 CONSTRAINT "bulk_listing_batches_scope" CHECK("scope" IN('selected','page','filtered')),
 CONSTRAINT "bulk_listing_batches_workspace_id_fkey" FOREIGN KEY("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "bulk_listing_batches_scope_key" ON "bulk_listing_batches"("id","workspace_id");
CREATE UNIQUE INDEX "bulk_listing_batches_request_key" ON "bulk_listing_batches"("workspace_id","request_key");
CREATE INDEX "bulk_listing_batches_history_idx" ON "bulk_listing_batches"("workspace_id","created_at");
CREATE TABLE "bulk_listing_items" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"batch_id" UUID NOT NULL,"listing_id" TEXT NOT NULL,"position" INTEGER NOT NULL,
 "snapshot" JSONB NOT NULL,"status" VARCHAR(24) NOT NULL DEFAULT 'ready',"sync_job_id" UUID,"attempts" INTEGER NOT NULL DEFAULT 0,
 "result" JSONB NOT NULL DEFAULT '{}',"updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "bulk_listing_items_pkey" PRIMARY KEY("id"),
 CONSTRAINT "bulk_listing_items_status" CHECK("status" IN('ready','excluded','applied','failed','requires_review','uncertain','queued','running')),
 CONSTRAINT "bulk_listing_items_position" CHECK("position">=0 AND "attempts">=0),
 CONSTRAINT "bulk_listing_items_batch_id_workspace_id_fkey" FOREIGN KEY("batch_id","workspace_id") REFERENCES "bulk_listing_batches"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "bulk_listing_items_listing_id_workspace_id_fkey" FOREIGN KEY("listing_id","workspace_id") REFERENCES "listings"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
 CONSTRAINT "bulk_listing_items_sync_job_id_workspace_id_fkey" FOREIGN KEY("sync_job_id","workspace_id") REFERENCES "etsy_sync_jobs"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "bulk_listing_items_scope_key" ON "bulk_listing_items"("id","workspace_id");
CREATE UNIQUE INDEX "bulk_listing_items_listing_key" ON "bulk_listing_items"("batch_id","listing_id");
CREATE UNIQUE INDEX "bulk_listing_items_position_key" ON "bulk_listing_items"("batch_id","position");
CREATE INDEX "bulk_listing_items_status_idx" ON "bulk_listing_items"("workspace_id","batch_id","status");
CREATE TABLE "bulk_listing_decisions" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"batch_id" UUID NOT NULL,"fingerprint" VARCHAR(64) NOT NULL,
 "actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,"request_key" UUID NOT NULL,"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "bulk_listing_decisions_pkey" PRIMARY KEY("id"),
 CONSTRAINT "bulk_listing_decisions_batch_id_workspace_id_fkey" FOREIGN KEY("batch_id","workspace_id") REFERENCES "bulk_listing_batches"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "bulk_listing_decisions_batch_id_key" ON "bulk_listing_decisions"("batch_id");
CREATE UNIQUE INDEX "bulk_listing_decisions_scope_key" ON "bulk_listing_decisions"("batch_id","workspace_id");
CREATE UNIQUE INDEX "bulk_listing_decisions_request_key" ON "bulk_listing_decisions"("workspace_id","request_key");
CREATE TABLE "bulk_listing_events" (
 "id" UUID NOT NULL,"workspace_id" TEXT NOT NULL,"batch_id" UUID NOT NULL,"item_id" UUID,"action" VARCHAR(40) NOT NULL,
 "actor_id" TEXT NOT NULL,"actor_name" TEXT NOT NULL,"outcome" VARCHAR(24) NOT NULL,"details" JSONB NOT NULL DEFAULT '{}',
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "bulk_listing_events_pkey" PRIMARY KEY("id"),
 CONSTRAINT "bulk_listing_events_batch_id_workspace_id_fkey" FOREIGN KEY("batch_id","workspace_id") REFERENCES "bulk_listing_batches"("id","workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX "bulk_listing_events_history_idx" ON "bulk_listing_events"("workspace_id","batch_id","created_at");
CREATE FUNCTION pp_bulk_listing_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Bulk previews, decisions and history are immutable; prepare a new preview.' USING ERRCODE='23514';END$$;
CREATE TRIGGER bulk_listing_batches_immutable BEFORE UPDATE OR DELETE ON bulk_listing_batches FOR EACH ROW EXECUTE FUNCTION pp_bulk_listing_immutable();
CREATE TRIGGER bulk_listing_decisions_immutable BEFORE UPDATE OR DELETE ON bulk_listing_decisions FOR EACH ROW EXECUTE FUNCTION pp_bulk_listing_immutable();
CREATE TRIGGER bulk_listing_events_immutable BEFORE UPDATE OR DELETE ON bulk_listing_events FOR EACH ROW EXECUTE FUNCTION pp_bulk_listing_immutable();
CREATE FUNCTION pp_bulk_listing_item_immutable() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Bulk item evidence cannot be deleted';END IF;
 IF ROW(NEW.id,NEW.workspace_id,NEW.batch_id,NEW.listing_id,NEW.position,NEW.snapshot) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.batch_id,OLD.listing_id,OLD.position,OLD.snapshot) THEN RAISE EXCEPTION 'The reviewed bulk selection and snapshot cannot change';END IF;
 IF OLD.status='applied' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'A confirmed bulk success cannot be retried or overwritten';END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER bulk_listing_items_immutable BEFORE UPDATE OR DELETE ON bulk_listing_items FOR EACH ROW EXECUTE FUNCTION pp_bulk_listing_item_immutable();
COMMIT;
