BEGIN;
-- AlterTable
ALTER TABLE "workspace_tasks" ALTER COLUMN "listing_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "supplier_inspection_id" UUID,
ADD COLUMN     "supplier_sample_id" UUID,
ALTER COLUMN "listing_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "name_key" VARCHAR(200) NOT NULL,
    "website" VARCHAR(2000),
    "creator_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_options" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(200) NOT NULL,
    "variant" JSONB NOT NULL,
    "requirements" JSONB NOT NULL,
    "costs" JSONB NOT NULL,
    "markets" TEXT[],
    "terms" VARCHAR(6000) NOT NULL,
    "provenance" JSONB NOT NULL,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ(6),
    "withdrawal_reason" VARCHAR(2000),
    "withdrawn_by_id" TEXT,
    "withdrawn_by_name" TEXT,

    CONSTRAINT "supplier_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_samples" (
    "id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "variant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "print_approval_id" UUID NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "planned_cost_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "notes" VARCHAR(4000),
    "current_inspection" INTEGER NOT NULL DEFAULT 0,
    "request_key" UUID NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "creator_id" TEXT NOT NULL,
    "creator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_sample_photos" (
    "id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "sample_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "request_key" UUID NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "uploader_name" TEXT NOT NULL,
    "filename" VARCHAR(240) NOT NULL,
    "content_type" VARCHAR(32) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "input_sha256" VARCHAR(64) NOT NULL,
    "object_key" VARCHAR(500) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "width" INTEGER,
    "height" INTEGER,
    "sha256" VARCHAR(64),
    "has_alpha" BOOLEAN,
    "orientation" INTEGER,
    "operation_id" UUID,
    "operation_expires_at" TIMESTAMPTZ(6),
    "failure_reason" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "supplier_sample_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_inspections" (
    "id" UUID NOT NULL,
    "sample_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "sample_reference" VARCHAR(240) NOT NULL,
    "findings" JSONB NOT NULL,
    "overall_pass" BOOLEAN NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "request_key" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_inspection_photos" (
    "inspection_id" UUID NOT NULL,
    "sample_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "photo_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "supplier_inspection_photos_pkey" PRIMARY KEY ("inspection_id","photo_id")
);

-- CreateTable
CREATE TABLE "supplier_variant_mappings" (
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "market" VARCHAR(2) NOT NULL,
    "number" INTEGER NOT NULL,
    "option_id" UUID NOT NULL,
    "print_approval_id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_variant_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "option_id" UUID NOT NULL,
    "sample_id" UUID,
    "mapping_id" UUID,
    "event" VARCHAR(40) NOT NULL,
    "details" JSONB NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_scope_key" ON "suppliers"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_name_key" ON "suppliers"("workspace_id", "name_key");

-- CreateIndex
CREATE INDEX "supplier_options_workspace_created_idx" ON "supplier_options"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_options_scope_key" ON "supplier_options"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_options_request_key" ON "supplier_options"("workspace_id", "request_key");

-- CreateIndex
CREATE INDEX "supplier_samples_option_market_idx" ON "supplier_samples"("option_id", "market", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_samples_id_scope_key" ON "supplier_samples"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_samples_scope_key" ON "supplier_samples"("id", "option_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_samples_request_key" ON "supplier_samples"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_sample_photos_object_key_key" ON "supplier_sample_photos"("object_key");

-- CreateIndex
CREATE INDEX "supplier_sample_photos_sample_created_idx" ON "supplier_sample_photos"("sample_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_sample_photos_scope_key" ON "supplier_sample_photos"("id", "sample_id", "option_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_sample_photos_request_key" ON "supplier_sample_photos"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_inspections_scope_key" ON "supplier_inspections"("id", "sample_id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_inspections_number_key" ON "supplier_inspections"("sample_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_inspections_request_key" ON "supplier_inspections"("workspace_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_inspection_photos_order_key" ON "supplier_inspection_photos"("inspection_id", "position");

-- CreateIndex
CREATE INDEX "supplier_variant_mappings_lookup_idx" ON "supplier_variant_mappings"("workspace_id", "variant_id", "market");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_variant_mappings_scope_key" ON "supplier_variant_mappings"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_variant_mappings_revision_key" ON "supplier_variant_mappings"("variant_id", "market", "number");

-- CreateIndex
CREATE INDEX "supplier_events_option_created_idx" ON "supplier_events"("option_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_supplier_inspection_id_key" ON "approval_requests"("supplier_inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_supplier_inspection_scope_key" ON "approval_requests"("supplier_inspection_id", "supplier_sample_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_supplier_sample_id_workspace_id_fkey" FOREIGN KEY ("supplier_sample_id", "workspace_id") REFERENCES "supplier_samples"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_supplier_inspection_id_supplier_sample_i_fkey" FOREIGN KEY ("supplier_inspection_id", "supplier_sample_id", "workspace_id") REFERENCES "supplier_inspections"("id", "sample_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_options" ADD CONSTRAINT "supplier_options_supplier_id_workspace_id_fkey" FOREIGN KEY ("supplier_id", "workspace_id") REFERENCES "suppliers"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_samples" ADD CONSTRAINT "supplier_samples_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_samples" ADD CONSTRAINT "supplier_samples_variant_id_product_id_workspace_id_fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_samples" ADD CONSTRAINT "supplier_samples_print_approval_id_workspace_id_fkey" FOREIGN KEY ("print_approval_id", "workspace_id") REFERENCES "print_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_sample_photos" ADD CONSTRAINT "supplier_sample_photos_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_sample_photos" ADD CONSTRAINT "supplier_sample_photos_sample_id_option_id_workspace_id_fkey" FOREIGN KEY ("sample_id", "option_id", "workspace_id") REFERENCES "supplier_samples"("id", "option_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_inspections" ADD CONSTRAINT "supplier_inspections_sample_id_option_id_workspace_id_fkey" FOREIGN KEY ("sample_id", "option_id", "workspace_id") REFERENCES "supplier_samples"("id", "option_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_inspections" ADD CONSTRAINT "supplier_inspections_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_inspection_photos" ADD CONSTRAINT "supplier_inspection_photos_inspection_id_sample_id_workspa_fkey" FOREIGN KEY ("inspection_id", "sample_id", "workspace_id") REFERENCES "supplier_inspections"("id", "sample_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_inspection_photos" ADD CONSTRAINT "supplier_inspection_photos_photo_id_sample_id_option_id_wo_fkey" FOREIGN KEY ("photo_id", "sample_id", "option_id", "workspace_id") REFERENCES "supplier_sample_photos"("id", "sample_id", "option_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_variant_mappings" ADD CONSTRAINT "supplier_variant_mappings_variant_id_product_id_workspace__fkey" FOREIGN KEY ("variant_id", "product_id", "workspace_id") REFERENCES "product_variants"("id", "product_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_variant_mappings" ADD CONSTRAINT "supplier_variant_mappings_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_variant_mappings" ADD CONSTRAINT "supplier_variant_mappings_print_approval_id_workspace_id_fkey" FOREIGN KEY ("print_approval_id", "workspace_id") REFERENCES "print_approvals"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_events" ADD CONSTRAINT "supplier_events_option_id_workspace_id_fkey" FOREIGN KEY ("option_id", "workspace_id") REFERENCES "supplier_options"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_events" ADD CONSTRAINT "supplier_events_sample_id_option_id_workspace_id_fkey" FOREIGN KEY ("sample_id", "option_id", "workspace_id") REFERENCES "supplier_samples"("id", "option_id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "supplier_events" ADD CONSTRAINT "supplier_events_mapping_id_workspace_id_fkey" FOREIGN KEY ("mapping_id", "workspace_id") REFERENCES "supplier_variant_mappings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Ordinary PP-004 checklist work still requires a real listing. Supplier
-- decisions use real approval tasks with their sample as the related record.
ALTER TABLE workspace_tasks ADD CONSTRAINT workspace_tasks_related_record_check CHECK (kind = 'approval' OR listing_id IS NOT NULL);
ALTER TABLE approval_requests DROP CONSTRAINT approval_requests_subject_check;
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_subject_check CHECK (
  (subject_kind = 'title' AND listing_id IS NOT NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND subject_snapshot IS NULL) OR
  (subject_kind = 'personalisation' AND listing_id IS NOT NULL AND personalisation_revision_id IS NOT NULL AND personalisation_preview_id IS NOT NULL AND supplier_sample_id IS NULL AND supplier_inspection_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot) = 'object') OR
  (subject_kind = 'supplier_spend' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot) = 'object') OR
  (subject_kind = 'supplier_quality' AND listing_id IS NULL AND personalisation_revision_id IS NULL AND personalisation_preview_id IS NULL AND supplier_sample_id IS NOT NULL AND supplier_inspection_id IS NOT NULL AND subject_snapshot IS NOT NULL AND jsonb_typeof(subject_snapshot) = 'object')
);
CREATE UNIQUE INDEX approval_requests_supplier_spend_key ON approval_requests(supplier_sample_id) WHERE subject_kind = 'supplier_spend';
CREATE UNIQUE INDEX approval_requests_supplier_pending_key ON approval_requests(supplier_sample_id,subject_kind) WHERE subject_kind IN ('supplier_spend','supplier_quality') AND status = 'pending';

ALTER TABLE suppliers ADD CONSTRAINT suppliers_values_check CHECK (length(trim(name)) > 0 AND length(trim(name_key)) > 0);
ALTER TABLE supplier_options ADD CONSTRAINT supplier_options_values_check CHECK (COALESCE((
  length(trim(name)) > 0 AND length(trim(reference)) > 0 AND length(trim(terms)) > 0 AND request_fingerprint ~ '^[a-f0-9]{64}$' AND
  jsonb_typeof(variant) = 'object' AND jsonb_typeof(requirements) = 'object' AND jsonb_typeof(costs) = 'object' AND jsonb_typeof(provenance) = 'object' AND
  (requirements->>'widthMm')::numeric > 0 AND (requirements->>'heightMm')::numeric > 0 AND (requirements->>'minPpi')::integer BETWEEN 1 AND 1200 AND (requirements->>'maxBytes')::integer BETWEEN 1 AND 1000000000 AND jsonb_typeof(requirements->'formats') = 'array' AND jsonb_array_length(requirements->'formats') BETWEEN 1 AND 2 AND
  costs->>'currency' IN ('GBP','EUR','USD','CAD','AUD') AND costs ?& array['unitCostMinor','shippingCostMinor','sampleCostMinor'] AND
  (costs->'unitCostMinor' = 'null'::jsonb OR (costs->>'unitCostMinor')::numeric BETWEEN 0 AND 1000000000) AND
  (costs->'shippingCostMinor' = 'null'::jsonb OR (costs->>'shippingCostMinor')::numeric BETWEEN 0 AND 1000000000) AND
  (costs->'sampleCostMinor' = 'null'::jsonb OR (costs->>'sampleCostMinor')::numeric BETWEEN 0 AND 1000000000) AND
  cardinality(markets) BETWEEN 1 AND 100 AND provenance->>'kind' IN ('manual','verified') AND
  (provenance->>'kind' = 'manual' OR (length(trim(provenance->>'reference')) > 0 AND jsonb_typeof(provenance->'checkedAt') = 'string' AND provenance->'checkedBy'->>'id' = creator_id)) AND
  ((withdrawn_at IS NULL AND withdrawal_reason IS NULL AND withdrawn_by_id IS NULL AND withdrawn_by_name IS NULL) OR (withdrawn_at IS NOT NULL AND withdrawal_reason IS NOT NULL AND length(trim(withdrawal_reason)) > 0 AND withdrawn_by_id IS NOT NULL AND withdrawn_by_name IS NOT NULL))
),false));
ALTER TABLE supplier_samples ADD CONSTRAINT supplier_samples_values_check CHECK (market ~ '^[A-Z]{2}$' AND market <> 'UK' AND planned_cost_minor BETWEEN 0 AND 1000000000 AND currency IN ('GBP','EUR','USD','CAD','AUD') AND current_inspection >= 0 AND request_fingerprint ~ '^[a-f0-9]{64}$');
ALTER TABLE supplier_sample_photos ADD CONSTRAINT supplier_sample_photos_values_check CHECK (
  status IN ('pending','processing','failed','completed') AND content_type IN ('image/png','image/jpeg') AND byte_size BETWEEN 1 AND 10485760 AND input_sha256 ~ '^[a-f0-9]{64}$' AND
  object_key = 'supplier-sample-photos/' || workspace_id || '/' || sample_id::text || '/' || id::text || '/original' AND
  ((status = 'processing' AND operation_id IS NOT NULL AND operation_expires_at IS NOT NULL) OR (status <> 'processing' AND operation_id IS NULL AND operation_expires_at IS NULL)) AND
  ((status = 'completed' AND completed_at IS NOT NULL AND sha256 IS NOT NULL AND sha256 = input_sha256 AND width IS NOT NULL AND height IS NOT NULL AND width > 0 AND height > 0 AND width::bigint * height::bigint <= 50000000 AND has_alpha IS NOT NULL AND orientation IS NOT NULL AND orientation BETWEEN 1 AND 8) OR
   (status <> 'completed' AND completed_at IS NULL AND sha256 IS NULL AND width IS NULL AND height IS NULL AND has_alpha IS NULL AND orientation IS NULL))
);
ALTER TABLE supplier_inspections ADD CONSTRAINT supplier_inspections_values_check CHECK (COALESCE((number > 0 AND length(trim(sample_reference)) > 0 AND fingerprint ~ '^[a-f0-9]{64}$' AND jsonb_typeof(findings) = 'object' AND findings->>'printQuality' IN ('pass','fail') AND findings->>'paper' IN ('pass','fail') AND findings->>'frame' IN ('pass','fail','not_applicable') AND findings->>'packaging' IN ('pass','fail') AND findings->>'delivery' IN ('pass','fail') AND length(trim(findings->>'notes')) > 0 AND overall_pass = (findings->>'printQuality' = 'pass' AND findings->>'paper' = 'pass' AND findings->>'frame' IN ('pass','not_applicable') AND findings->>'packaging' = 'pass' AND findings->>'delivery' = 'pass')),false));
ALTER TABLE supplier_inspection_photos ADD CONSTRAINT supplier_inspection_photos_position_check CHECK (position BETWEEN 1 AND 20);
ALTER TABLE supplier_variant_mappings ADD CONSTRAINT supplier_variant_mappings_values_check CHECK (number > 0 AND market ~ '^[A-Z]{2}$' AND market <> 'UK');
ALTER TABLE supplier_events ADD CONSTRAINT supplier_events_values_check CHECK (event IN ('option_created','option_withdrawn','sample_recorded','inspection_recorded','variant_mapped') AND jsonb_typeof(details) = 'object');

CREATE FUNCTION pp_supplier_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Supplier source, sample evidence, mappings and action history are retained unchanged'; END $$;
CREATE TRIGGER suppliers_immutable BEFORE UPDATE OR DELETE ON suppliers FOR EACH ROW EXECUTE FUNCTION pp_supplier_immutable_guard();
CREATE TRIGGER supplier_inspections_immutable BEFORE UPDATE OR DELETE ON supplier_inspections FOR EACH ROW EXECUTE FUNCTION pp_supplier_immutable_guard();
CREATE TRIGGER supplier_inspection_photos_immutable BEFORE UPDATE OR DELETE ON supplier_inspection_photos FOR EACH ROW EXECUTE FUNCTION pp_supplier_immutable_guard();
CREATE TRIGGER supplier_mappings_immutable BEFORE UPDATE OR DELETE ON supplier_variant_mappings FOR EACH ROW EXECUTE FUNCTION pp_supplier_immutable_guard();
CREATE TRIGGER supplier_events_immutable BEFORE UPDATE OR DELETE ON supplier_events FOR EACH ROW EXECUTE FUNCTION pp_supplier_immutable_guard();

CREATE FUNCTION pp_supplier_option_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Supplier option specifications are retained'; END IF;
  IF OLD.withdrawn_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Withdrawal history is retained unchanged'; END IF;
  IF ROW(NEW.id,NEW.supplier_id,NEW.workspace_id,NEW.name,NEW.reference,NEW.variant,NEW.requirements,NEW.costs,NEW.markets,NEW.terms,NEW.provenance,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.supplier_id,OLD.workspace_id,OLD.name,OLD.reference,OLD.variant,OLD.requirements,OLD.costs,OLD.markets,OLD.terms,OLD.provenance,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Changed supplier terms require a new exact option'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_options_guard BEFORE UPDATE OR DELETE ON supplier_options FOR EACH ROW EXECUTE FUNCTION pp_supplier_option_guard();

CREATE FUNCTION pp_supplier_sample_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Supplier sample and spend identity are retained'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id,NEW.option_id,NEW.workspace_id,NEW.variant_id,NEW.product_id,NEW.print_approval_id,NEW.market,NEW.planned_cost_minor,NEW.currency,NEW.notes,NEW.request_key,NEW.request_fingerprint,NEW.creator_id,NEW.creator_name,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.option_id,OLD.workspace_id,OLD.variant_id,OLD.product_id,OLD.print_approval_id,OLD.market,OLD.planned_cost_minor,OLD.currency,OLD.notes,OLD.request_key,OLD.request_fingerprint,OLD.creator_id,OLD.creator_name,OLD.created_at) THEN RAISE EXCEPTION 'Sample planning and spending terms are immutable'; END IF;
    IF NEW.current_inspection <> OLD.current_inspection + 1 OR NOT EXISTS (SELECT 1 FROM supplier_inspections i WHERE i.sample_id = NEW.id AND i.workspace_id = NEW.workspace_id AND i.number = NEW.current_inspection) OR EXISTS (SELECT 1 FROM approval_requests a JOIN supplier_inspections i ON i.id = a.supplier_inspection_id WHERE i.sample_id = OLD.id AND i.number = OLD.current_inspection AND a.status IN ('pending','approved')) THEN RAISE EXCEPTION 'A submitted quality inspection is frozen; revised findings require an editable sample'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM product_variants v JOIN products p ON p.id = v.product_id AND p.workspace_id = v.workspace_id JOIN print_approvals a ON a.id = NEW.print_approval_id AND a.workspace_id = v.workspace_id JOIN print_revisions r ON r.id = a.revision_id AND r.workspace_id = a.workspace_id JOIN artwork_renders output ON output.id = a.render_id AND output.workspace_id = a.workspace_id JOIN supplier_options o ON o.id = NEW.option_id AND o.workspace_id = v.workspace_id WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id AND v.workspace_id = NEW.workspace_id AND p.type = 'physical' AND v.status <> 'archived' AND p.source_artwork_id = r.artwork_id AND output.status = 'completed' AND output.output_sha256 = a.output_checksum AND o.withdrawn_at IS NULL AND NEW.market = ANY(o.markets) AND NEW.currency = o.costs->>'currency') THEN RAISE EXCEPTION 'A sample requires its current exact option, physical variant, approved source print and supported market'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_samples_guard BEFORE INSERT OR UPDATE OR DELETE ON supplier_samples FOR EACH ROW EXECUTE FUNCTION pp_supplier_sample_guard();

CREATE FUNCTION pp_supplier_photo_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Sample photo provenance is retained'; END IF;
  IF OLD.status = 'completed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Completed inspection photo bytes are immutable'; END IF;
  IF ROW(NEW.id,NEW.workspace_id,NEW.option_id,NEW.sample_id,NEW.request_key,NEW.uploader_id,NEW.uploader_name,NEW.filename,NEW.content_type,NEW.byte_size,NEW.input_sha256,NEW.object_key,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.option_id,OLD.sample_id,OLD.request_key,OLD.uploader_id,OLD.uploader_name,OLD.filename,OLD.content_type,OLD.byte_size,OLD.input_sha256,OLD.object_key,OLD.created_at) THEN RAISE EXCEPTION 'Inspection photo attempt identity is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_sample_photos_guard BEFORE UPDATE OR DELETE ON supplier_sample_photos FOR EACH ROW EXECUTE FUNCTION pp_supplier_photo_guard();

CREATE FUNCTION pp_supplier_inspection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM supplier_samples s WHERE s.id = NEW.sample_id AND s.option_id = NEW.option_id AND s.workspace_id = NEW.workspace_id AND NEW.number = s.current_inspection + 1 AND NOT EXISTS (SELECT 1 FROM approval_requests a JOIN supplier_inspections i ON i.id = a.supplier_inspection_id WHERE i.sample_id = s.id AND i.number = s.current_inspection AND a.status IN ('pending','approved'))) THEN RAISE EXCEPTION 'Inspect only the next editable sample revision'; END IF;
  IF NEW.findings->>'frame' = 'not_applicable' AND NOT EXISTS (SELECT 1 FROM supplier_options o WHERE o.id = NEW.option_id AND lower(o.variant->>'frame') = 'unframed') THEN RAISE EXCEPTION 'A framed sample requires an actual frame assessment'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_inspections_guard BEFORE INSERT ON supplier_inspections FOR EACH ROW EXECUTE FUNCTION pp_supplier_inspection_guard();

CREATE FUNCTION pp_supplier_inspection_photo_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM approval_requests WHERE supplier_inspection_id = NEW.inspection_id) OR NOT EXISTS (SELECT 1 FROM supplier_sample_photos p WHERE p.id = NEW.photo_id AND p.sample_id = NEW.sample_id AND p.option_id = NEW.option_id AND p.workspace_id = NEW.workspace_id AND p.status = 'completed') THEN RAISE EXCEPTION 'Retain completed same-sample photos before requesting quality review'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_inspection_photos_guard BEFORE INSERT ON supplier_inspection_photos FOR EACH ROW EXECUTE FUNCTION pp_supplier_inspection_photo_guard();

CREATE FUNCTION pp_supplier_mapping_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.number <> COALESCE((SELECT max(number) FROM supplier_variant_mappings WHERE variant_id = NEW.variant_id AND market = NEW.market),0) + 1 THEN RAISE EXCEPTION 'A supplier mapping appends its next immutable market version'; END IF;
  IF NOT EXISTS (SELECT 1 FROM product_variants v JOIN products p ON p.id = v.product_id AND p.workspace_id = v.workspace_id JOIN supplier_options o ON o.id = NEW.option_id AND o.workspace_id = v.workspace_id JOIN print_approvals a ON a.id = NEW.print_approval_id AND a.workspace_id = v.workspace_id JOIN print_revisions r ON r.id = a.revision_id AND r.workspace_id = a.workspace_id JOIN artwork_renders output ON output.id = a.render_id AND output.workspace_id = a.workspace_id WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id AND v.workspace_id = NEW.workspace_id AND v.status <> 'archived' AND p.type = 'physical' AND p.source_artwork_id = r.artwork_id AND o.withdrawn_at IS NULL AND NEW.market = ANY(o.markets) AND output.status = 'completed' AND output.output_sha256 = a.output_checksum AND output.output_byte_size <= (o.requirements->>'maxBytes')::integer AND (r.settings->>'ppi')::integer >= (o.requirements->>'minPpi')::integer AND (o.requirements->'formats') ? (r.settings->>'format') AND lower(coalesce(v.frame,'Unframed')) = lower(o.variant->>'frame') AND lower(coalesce(v.finish,'')) = lower(coalesce(o.variant->>'finish',''))) THEN RAISE EXCEPTION 'Map only current physical variants to a supported exact option and approved source print'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_variant_mappings_guard BEFORE INSERT ON supplier_variant_mappings FOR EACH ROW EXECUTE FUNCTION pp_supplier_mapping_guard();

CREATE FUNCTION pp_supplier_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inspection supplier_inspections%ROWTYPE;
  photo jsonb;
  ordinal bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN IF OLD.subject_kind IN ('supplier_spend','supplier_quality') THEN RAISE EXCEPTION 'Supplier approval history is retained'; END IF; RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND OLD.subject_kind IN ('supplier_spend','supplier_quality') THEN
    IF OLD.status <> 'pending' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Supplier terminal decisions are immutable'; END IF;
    IF ROW(NEW.id,NEW.workspace_id,NEW.listing_id,NEW.title_version,NEW.subject_kind,NEW.subject_snapshot,NEW.supplier_sample_id,NEW.supplier_inspection_id,NEW.submitted_title,NEW.requester_id,NEW.requester_name,NEW.due_date,NEW.change_summary,NEW.task_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.workspace_id,OLD.listing_id,OLD.title_version,OLD.subject_kind,OLD.subject_snapshot,OLD.supplier_sample_id,OLD.supplier_inspection_id,OLD.submitted_title,OLD.requester_id,OLD.requester_name,OLD.due_date,OLD.change_summary,OLD.task_id,OLD.created_at) THEN RAISE EXCEPTION 'Supplier approval source snapshots are immutable'; END IF;
  END IF;
  IF NEW.subject_kind NOT IN ('supplier_spend','supplier_quality') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW.status IN ('approved','changes_requested') THEN
    IF NOT EXISTS (SELECT 1 FROM supplier_samples s JOIN supplier_options o ON o.id = s.option_id AND o.workspace_id = s.workspace_id WHERE s.id = NEW.supplier_sample_id AND s.workspace_id = NEW.workspace_id AND o.withdrawn_at IS NULL AND NEW.subject_snapshot->>'subjectKind' = NEW.subject_kind AND NEW.subject_snapshot->'option'->>'id' = o.id::text AND NEW.subject_snapshot->'option'->'variant' = o.variant AND NEW.subject_snapshot->'option'->'requirements' = o.requirements AND NEW.subject_snapshot->'option'->'costs' = o.costs AND NEW.subject_snapshot->'option'->>'terms' = o.terms AND NEW.subject_snapshot->'sample'->>'id' = s.id::text AND NEW.subject_snapshot->'sample'->>'market' = s.market AND NEW.subject_snapshot->'sample'->>'plannedCostMinor' = s.planned_cost_minor::text AND NEW.subject_snapshot->'sample'->>'currency' = s.currency AND NEW.subject_snapshot->'sample'->'variant'->>'id' = s.variant_id::text AND NEW.subject_snapshot->'sample'->'print'->>'approvalId' = s.print_approval_id::text) THEN RAISE EXCEPTION 'Review the exact current supplier option and immutable sample terms'; END IF;
    IF NEW.subject_kind = 'supplier_quality' THEN
      SELECT i.* INTO inspection FROM supplier_inspections i JOIN supplier_samples s ON s.id = i.sample_id AND s.workspace_id = i.workspace_id WHERE i.id = NEW.supplier_inspection_id AND i.sample_id = NEW.supplier_sample_id AND i.workspace_id = NEW.workspace_id AND i.number = s.current_inspection;
      IF inspection.id IS NULL OR NEW.title_version <> inspection.number OR NEW.subject_snapshot->'inspection'->>'id' IS DISTINCT FROM inspection.id::text OR NEW.subject_snapshot->'inspection'->>'sampleReference' IS DISTINCT FROM inspection.sample_reference OR NEW.subject_snapshot->'inspection'->'findings' IS DISTINCT FROM inspection.findings OR NEW.subject_snapshot->'inspection'->>'overallPass' IS DISTINCT FROM inspection.overall_pass::text OR jsonb_typeof(NEW.subject_snapshot->'inspection'->'photos') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.subject_snapshot->'inspection'->'photos') NOT BETWEEN 1 AND 20 OR jsonb_array_length(NEW.subject_snapshot->'inspection'->'photos') IS DISTINCT FROM (SELECT count(*)::integer FROM supplier_inspection_photos WHERE inspection_id = inspection.id) THEN RAISE EXCEPTION 'Quality review needs the exact latest findings, sample reference and photos'; END IF;
      FOR photo,ordinal IN SELECT value,ordinality FROM jsonb_array_elements(NEW.subject_snapshot->'inspection'->'photos') WITH ORDINALITY LOOP
        IF NOT EXISTS (SELECT 1 FROM supplier_inspection_photos link JOIN supplier_sample_photos p ON p.id = link.photo_id AND p.sample_id = link.sample_id AND p.option_id = link.option_id AND p.workspace_id = link.workspace_id WHERE link.inspection_id = inspection.id AND link.position = ordinal AND p.status = 'completed' AND photo->>'id' = p.id::text AND photo->>'sha256' = p.sha256 AND photo->>'byteSize' = p.byte_size::text AND photo->>'width' = p.width::text AND photo->>'height' = p.height::text) THEN RAISE EXCEPTION 'Quality review photo must retain its exact private bytes'; END IF;
      END LOOP;
      IF NEW.status = 'approved' AND NOT inspection.overall_pass THEN RAISE EXCEPTION 'Failed sample findings cannot receive quality signoff'; END IF;
    ELSE
      IF NEW.title_version <> 1 OR NEW.subject_snapshot->'inspection' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Spend approval must remain separate from quality findings'; END IF;
    END IF;
  END IF;
  IF NEW.status IN ('approved','changes_requested') AND NOT EXISTS (SELECT 1 FROM workspaces w JOIN "user" actor ON actor.id = NEW.decision_actor_id LEFT JOIN workspace_memberships m ON m.workspace_id = w.id AND m.user_id = actor.id WHERE w.id = NEW.workspace_id AND actor.id = NEW.approver_id AND actor."emailVerified" = true AND actor.banned = false AND ((actor.id = w.owner_id AND actor.role = 'seller') OR (m.role = 'reviewer' AND actor.role IN ('seller','admin') AND NEW.authorized_by_id = w.owner_id AND NEW.authorized_at IS NOT NULL))) THEN RAISE EXCEPTION 'Only the named current owner or explicitly authorised Reviewer can decide supplier requests'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_requests_guard BEFORE INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION pp_supplier_request_guard();

COMMIT;
