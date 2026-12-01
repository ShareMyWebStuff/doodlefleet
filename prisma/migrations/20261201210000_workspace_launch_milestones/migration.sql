-- PP-006 stores only an explicitly designated launch milestone. Do not seed
-- milestones or mutate existing listings, task state, approvals or shop data.
BEGIN;
CREATE TABLE "workspace_launch_milestones" (
    "workspace_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "selected_by_id" TEXT NOT NULL,
    "selected_by_name" TEXT NOT NULL,
    "selected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_launch_milestones_pkey" PRIMARY KEY ("workspace_id"),
    CONSTRAINT "workspace_launch_milestones_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "workspace_launch_milestones_task_id_workspace_id_fkey" FOREIGN KEY ("task_id", "workspace_id") REFERENCES "workspace_tasks"("id", "workspace_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "workspace_launch_milestones_task_id_key" ON "workspace_launch_milestones"("task_id");
CREATE UNIQUE INDEX "workspace_launch_milestones_task_workspace_key" ON "workspace_launch_milestones"("task_id", "workspace_id");
COMMIT;
