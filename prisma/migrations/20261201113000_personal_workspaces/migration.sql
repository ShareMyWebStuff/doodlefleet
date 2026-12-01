-- PP-002 requires a maintenance window: stop and drain every old application
-- writer, apply this migration, then start the workspace-aware application.
-- An old binary cannot insert after workspace_id becomes required. The locks
-- below also serialize already-running writes with the validation/backfill.
-- All changes are atomic; failure leaves the pre-migration data intact.
BEGIN;

LOCK TABLE "user", "listings", "shops", "orders", "marketplace_connections"
    IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS "workspaces" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspaces_owner_id_fkey" FOREIGN KEY ("owner_id")
        REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX IF NOT EXISTS "workspaces_owner_id_key" ON "workspaces"("owner_id");
CREATE UNIQUE INDEX IF NOT EXISTS "workspaces_id_owner_id_key" ON "workspaces"("id", "owner_id");

ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "workspace_id" TEXT;
ALTER TABLE "shops" ADD COLUMN IF NOT EXISTS "workspace_id" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "workspace_id" TEXT;
ALTER TABLE "marketplace_connections" ADD COLUMN IF NOT EXISTS "workspace_id" TEXT;

-- BEGIN PERSONAL WORKSPACE BACKFILL
-- Include historical owners even if their platform role is now admin. This
-- preserves their data without granting them access to any seller operation.
INSERT INTO "workspaces" ("id", "owner_id")
SELECT gen_random_uuid()::text, owners."owner_id"
FROM (
    SELECT "id" AS "owner_id" FROM "user" WHERE "role" = 'seller'
    UNION SELECT "owner_id" FROM "listings"
    UNION SELECT "owner_id" FROM "shops"
    UNION SELECT "owner_id" FROM "orders"
    UNION SELECT "owner_id" FROM "marketplace_connections"
) AS owners
ON CONFLICT ("owner_id") DO NOTHING;

-- Only assign missing workspaces. Never replace an existing assignment on a
-- retry; a conflicting assignment is detected below and aborts the migration.
UPDATE "listings" AS record SET "workspace_id" = workspace."id"
FROM "workspaces" AS workspace
WHERE record."owner_id" = workspace."owner_id" AND record."workspace_id" IS NULL;
UPDATE "shops" AS record SET "workspace_id" = workspace."id"
FROM "workspaces" AS workspace
WHERE record."owner_id" = workspace."owner_id" AND record."workspace_id" IS NULL;
UPDATE "orders" AS record SET "workspace_id" = workspace."id"
FROM "workspaces" AS workspace
WHERE record."owner_id" = workspace."owner_id" AND record."workspace_id" IS NULL;
UPDATE "marketplace_connections" AS record SET "workspace_id" = workspace."id"
FROM "workspaces" AS workspace
WHERE record."owner_id" = workspace."owner_id" AND record."workspace_id" IS NULL;
-- END PERSONAL WORKSPACE BACKFILL

-- Check every row before making relationships required. SQL updates above do
-- not touch IDs, application timestamps, statuses, or nullable listing links.
DO $$
DECLARE
    resource_table TEXT;
    has_invalid_assignment BOOLEAN;
BEGIN
    FOREACH resource_table IN ARRAY ARRAY['listings', 'shops', 'orders', 'marketplace_connections']
    LOOP
        EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM %I AS record
             LEFT JOIN workspaces AS workspace
               ON workspace.id = record.workspace_id AND workspace.owner_id = record.owner_id
             WHERE workspace.id IS NULL)', resource_table)
            INTO has_invalid_assignment;
        IF has_invalid_assignment THEN
            RAISE EXCEPTION 'Personal workspace assignment validation failed for %', resource_table;
        END IF;
    END LOOP;
END $$;

ALTER TABLE "listings" ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "shops" ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "orders" ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "marketplace_connections" ALTER COLUMN "workspace_id" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "listings_id_workspace_id_key" ON "listings"("id", "workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "shops_id_workspace_id_key" ON "shops"("id", "workspace_id");
CREATE INDEX IF NOT EXISTS "listings_workspace_idx" ON "listings"("workspace_id");
CREATE INDEX IF NOT EXISTS "shops_workspace_idx" ON "shops"("workspace_id");
CREATE INDEX IF NOT EXISTS "orders_workspace_idx" ON "orders"("workspace_id");
CREATE INDEX IF NOT EXISTS "marketplace_connections_workspace_idx" ON "marketplace_connections"("workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "marketplace_connections_workspace_external_key"
    ON "marketplace_connections"("workspace_id", "marketplace", "external_shop_id");

-- Constraint guards make a full SQL retry harmless as well as the backfill.
DO $$
DECLARE
    resource_table TEXT;
    constraint_name TEXT;
BEGIN
    FOREACH resource_table IN ARRAY ARRAY['listings', 'shops', 'orders', 'marketplace_connections']
    LOOP
        constraint_name := resource_table || '_workspace_id_owner_id_fkey';
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = resource_table::regclass AND conname = constraint_name
        ) THEN
            EXECUTE format(
                'ALTER TABLE %I ADD CONSTRAINT %I
                 FOREIGN KEY (workspace_id, owner_id) REFERENCES workspaces(id, owner_id)
                 ON DELETE CASCADE ON UPDATE NO ACTION', resource_table, constraint_name);
        END IF;
    END LOOP;
END $$;

-- Replace the legacy same-owner relationship keys with same-workspace keys.
-- Legacy owner columns, owner foreign keys and owner indexes remain intact.
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_shop_id_owner_id_fkey";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_listing_id_owner_id_fkey";
ALTER TABLE "marketplace_connections" DROP CONSTRAINT IF EXISTS "marketplace_connections_shop_id_owner_id_fkey";

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'orders'::regclass AND conname = 'orders_shop_id_workspace_id_fkey') THEN
        ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_workspace_id_fkey"
            FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id")
            ON DELETE NO ACTION ON UPDATE NO ACTION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'orders'::regclass AND conname = 'orders_listing_id_workspace_id_fkey') THEN
        -- PostgreSQL MATCH SIMPLE permits listing_id NULL while workspace_id
        -- remains required; orders without listings are preserved unchanged.
        ALTER TABLE "orders" ADD CONSTRAINT "orders_listing_id_workspace_id_fkey"
            FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id")
            ON DELETE NO ACTION ON UPDATE NO ACTION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'marketplace_connections'::regclass AND conname = 'marketplace_connections_shop_id_workspace_id_fkey') THEN
        ALTER TABLE "marketplace_connections" ADD CONSTRAINT "marketplace_connections_shop_id_workspace_id_fkey"
            FOREIGN KEY ("shop_id", "workspace_id") REFERENCES "shops"("id", "workspace_id")
            ON DELETE NO ACTION ON UPDATE NO ACTION;
    END IF;
END $$;

COMMIT;
