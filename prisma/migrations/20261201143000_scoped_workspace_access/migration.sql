-- PP-003 adds explicit, revocable workspace grants without changing any
-- resource assignment or the PP-002 personal-workspace routing contract.
BEGIN;

ALTER TABLE "workspaces" ADD COLUMN "name" VARCHAR(200) NOT NULL DEFAULT 'Personal workspace';
UPDATE "workspaces" AS workspace
SET "name" = left(owner."name", 188) || '''s workspace'
FROM "user" AS owner WHERE owner."id" = workspace."owner_id";

CREATE TABLE "workspace_memberships" (
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_memberships_pkey" PRIMARY KEY ("workspace_id", "user_id"),
    CONSTRAINT "workspace_memberships_role_check" CHECK ("role" IN ('operator', 'reviewer')),
    CONSTRAINT "workspace_memberships_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "workspace_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_memberships_user_idx" ON "workspace_memberships"("user_id");

CREATE TABLE "workspace_invitations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "invited_by_id" TEXT NOT NULL,
    "accepted_by_id" TEXT,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "delivery_status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_invitations_role_check" CHECK ("role" IN ('operator', 'reviewer')),
    CONSTRAINT "workspace_invitations_email_check" CHECK ("email" = lower(btrim("email"))),
    CONSTRAINT "workspace_invitations_delivery_check" CHECK ("delivery_status" IN ('pending', 'sent', 'failed')),
    CONSTRAINT "workspace_invitations_consumption_check" CHECK (("accepted_at" IS NULL) = ("accepted_by_id" IS NULL) AND NOT ("accepted_at" IS NOT NULL AND "cancelled_at" IS NOT NULL)),
    CONSTRAINT "workspace_invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "workspace_invitations_token_hash_key" ON "workspace_invitations"("token_hash");
CREATE INDEX "workspace_invitations_workspace_email_idx" ON "workspace_invitations"("workspace_id", "email");
-- An expired invitation is resended or cancelled before a replacement is made.
CREATE UNIQUE INDEX "workspace_invitations_open_email_key" ON "workspace_invitations"("workspace_id", "email") WHERE "accepted_at" IS NULL AND "cancelled_at" IS NULL;

CREATE TABLE "workspace_access_audits" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "event" VARCHAR(16) NOT NULL,
    "target_email" VARCHAR(254),
    "target_user_id" TEXT,
    "invitation_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_access_audits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_access_audits_event_check" CHECK ("event" IN ('invited', 'resent', 'accepted', 'cancelled', 'revoked')),
    CONSTRAINT "workspace_access_audits_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_access_audits_workspace_created_idx" ON "workspace_access_audits"("workspace_id", "created_at");

COMMIT;
