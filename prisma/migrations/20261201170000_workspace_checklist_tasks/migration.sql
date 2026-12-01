-- PP-004 is additive. Tasks are created only by an authorised explicit action;
-- existing sellers, workspaces, listings, shops and orders are left untouched.
BEGIN;

CREATE TABLE "workspace_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "assignee_id" TEXT,
    "checklist_source_id" VARCHAR(5) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "expected_evidence" VARCHAR(2000) NOT NULL,
    "evidence_required" BOOLEAN NOT NULL DEFAULT true,
    "due_date" DATE,
    "status" VARCHAR(24) NOT NULL DEFAULT 'open',
    "next_action" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_tasks_source_check" CHECK ("checklist_source_id" IN ('01.07', '04.08', '16.03')),
    CONSTRAINT "workspace_tasks_title_check" CHECK (length(btrim("title")) > 0),
    CONSTRAINT "workspace_tasks_expected_evidence_check" CHECK (length(btrim("expected_evidence")) > 0),
    CONSTRAINT "workspace_tasks_status_check" CHECK ("status" IN ('open', 'in_progress', 'waiting_on_client', 'blocked', 'completed')),
    CONSTRAINT "workspace_tasks_next_action_check" CHECK ("status" NOT IN ('waiting_on_client', 'blocked') OR ("next_action" IS NOT NULL AND length(btrim("next_action")) > 0)),
    CONSTRAINT "workspace_tasks_version_check" CHECK ("version" >= 1),
    CONSTRAINT "workspace_tasks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "workspace_tasks_listing_id_workspace_id_fkey" FOREIGN KEY ("listing_id", "workspace_id") REFERENCES "listings"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "workspace_tasks_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "workspace_tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX "workspace_tasks_workspace_status_due_idx" ON "workspace_tasks"("workspace_id", "status", "due_date");
CREATE INDEX "workspace_tasks_workspace_assignee_idx" ON "workspace_tasks"("workspace_id", "assignee_id");

CREATE TABLE "workspace_task_completions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "task_version" INTEGER NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_task_completions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_task_completions_evidence_check" CHECK (length("evidence") <= 4000),
    CONSTRAINT "workspace_task_completions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_task_completions_task_created_idx" ON "workspace_task_completions"("task_id", "created_at");
CREATE UNIQUE INDEX "workspace_task_completions_task_version_key" ON "workspace_task_completions"("task_id", "task_version");

CREATE TABLE "workspace_task_events" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "task_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "event" VARCHAR(24) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_task_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_task_events_event_check" CHECK ("event" IN ('created', 'updated', 'assigned', 'status_changed', 'completed', 'reopened')),
    CONSTRAINT "workspace_task_events_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "workspace_tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "workspace_task_events_task_created_idx" ON "workspace_task_events"("task_id", "created_at");

COMMIT;
