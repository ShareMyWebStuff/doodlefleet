import { createTaskRepository as realTasks } from "../../lib/workspaces/tasks";
import { serviceWorkloadFixtureClock } from "./service-workload-clock";
export * from "../../lib/workspaces/tasks";
/** Keep task handler access and version checks intact; replace only the default
 * clock inside this isolated fixture, so cover expiry is deterministic. */
export function createTaskRepository(...args: Parameters<typeof realTasks>) {
  const [database, options] = args;
  return realTasks(database, { ...options, now: options?.now ?? serviceWorkloadFixtureClock() });
}
