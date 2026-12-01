-- PP-005 records title snapshots and explicit consent without publishing,
-- spending, changing platform roles or granting standing reviewer powers.
BEGIN;
ALTER TABLE "listings" ADD COLUMN "title_version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "listings" ADD CONSTRAINT "listings_title_version_check" CHECK ("title_version" >= 1);
CREATE TABLE "listing_title_versions" (
    "listing_id" TEXT NOT NULL,
    "title_version" INTEGER NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "listing_title_versions_pkey" PRIMARY KEY ("listing_id", "title_version"),
    CONSTRAINT "listing_title_versions_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE CASCADE ON UPDATE NO ACTION
);
INSERT INTO "listing_title_versions" ("listing_id", "title_version", "workspace_id", "title", "created_at")
SELECT "id", 1, "workspace_id", "title", "updated_at" FROM "listings";

ALTER TABLE "workspace_tasks" ADD COLUMN "kind" VARCHAR(16) NOT NULL DEFAULT 'checklist';
ALTER TABLE "workspace_tasks" DROP CONSTRAINT "workspace_tasks_source_check";
ALTER TABLE "workspace_tasks" ADD CONSTRAINT "workspace_tasks_source_check" CHECK (
    ("kind" = 'checklist' AND "checklist_source_id" IN ('01.07', '04.08', '16.03')) OR
    ("kind" = 'approval' AND "checklist_source_id" = 'PP005')
);
CREATE UNIQUE INDEX "workspace_tasks_id_workspace_key" ON "workspace_tasks"("id", "workspace_id");

CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "title_version" INTEGER NOT NULL,
    "submitted_title" TEXT NOT NULL,
    "previous_title" TEXT,
    "requester_id" TEXT NOT NULL,
    "requester_name" TEXT NOT NULL,
    "approver_id" TEXT NOT NULL,
    "approver_name" TEXT NOT NULL,
    "authorized_by_id" TEXT,
    "authorized_at" TIMESTAMPTZ(6),
    "due_date" DATE NOT NULL,
    "change_summary" VARCHAR(2000) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'pending',
    "decision_actor_id" TEXT,
    "decision_actor_name" TEXT,
    "decision_at" TIMESTAMPTZ(6),
    "decision_reason" VARCHAR(4000),
    "task_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_requests_status_check" CHECK ("status" IN ('pending','approved','changes_requested','superseded')),
    CONSTRAINT "approval_requests_authority_check" CHECK (("authorized_by_id" IS NULL) = ("authorized_at" IS NULL)),
    CONSTRAINT "approval_requests_decision_check" CHECK (
      ("status" IN ('approved','changes_requested') AND "decision_actor_id" IS NOT NULL AND "decision_actor_name" IS NOT NULL AND "decision_at" IS NOT NULL AND "decision_reason" IS NOT NULL) OR
      ("status" IN ('pending','superseded') AND "decision_actor_id" IS NULL AND "decision_actor_name" IS NULL AND "decision_at" IS NULL AND "decision_reason" IS NULL)
    ),
    CONSTRAINT "approval_requests_reason_check" CHECK ("status" <> 'changes_requested' OR length(btrim("decision_reason")) > 0),
    CONSTRAINT "approval_requests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "approval_requests_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "approval_requests_listing_id_title_version_fkey" FOREIGN KEY ("listing_id", "title_version") REFERENCES "listing_title_versions"("listing_id", "title_version") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "approval_requests_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "approval_requests_task_id_key" ON "approval_requests"("task_id");
CREATE UNIQUE INDEX "approval_requests_task_workspace_key" ON "approval_requests"("task_id", "workspace_id");
CREATE UNIQUE INDEX "approval_requests_listing_version_key" ON "approval_requests"("listing_id", "title_version");
CREATE UNIQUE INDEX "approval_requests_pending_listing_key" ON "approval_requests"("workspace_id", "listing_id") WHERE "status" = 'pending';
CREATE INDEX "approval_requests_workspace_approver_status_idx" ON "approval_requests"("workspace_id", "approver_id", "status");

CREATE TABLE "approval_events" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "event" VARCHAR(24) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_events_event_check" CHECK ("event" IN ('requested','approver_authorized','approved','changes_requested','superseded')),
    CONSTRAINT "approval_events_request_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "approval_events_request_sequence_idx" ON "approval_events"("approval_request_id", "sequence");
CREATE TABLE "approval_notifications" (
    "id" TEXT NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "event" VARCHAR(24) NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_notifications_event_check" CHECK ("event" IN ('requested','approved','changes_requested','superseded')),
    CONSTRAINT "approval_notifications_request_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "approval_notifications_request_event_key" ON "approval_notifications"("approval_request_id", "event");
CREATE INDEX "approval_notifications_recipient_created_idx" ON "approval_notifications"("recipient_id", "created_at");
COMMIT;
