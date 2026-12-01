"use client";

import { useActionState, useState } from "react";
import { designateLaunchMilestone } from "@/app/(seller)/workspaces/[workspaceId]/home-actions";
import { Button } from "@/components/ui/button";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/lib/workspaces/task-policy";

export function MilestoneForm({ workspaceId, tasks, currentTaskId }: {
  workspaceId: string; tasks: { id: string; title: string; status: string }[]; currentTaskId: string | null;
}) {
  const [state, action, pending] = useActionState(designateLaunchMilestone, {});
  const [selected, setSelected] = useState(currentTaskId ?? "");
  return <form action={action} className="mt-4 space-y-3">
    <input type="hidden" name="workspaceId" value={workspaceId} />
    <label className="block text-sm font-medium">Current launch milestone
      <select name="taskId" value={selected} onChange={(event) => setSelected(event.target.value)} disabled={pending} className="mt-2 min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base">
        <option value="">No launch milestone set</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title} · {TASK_STATUS_LABELS[task.status as TaskStatus] ?? task.status}</option>)}
      </select>
    </label>
    <Button type="submit" variant="outline" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : "Save launch milestone"}</Button>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}
