import { parseTaskFilters, taskQueryString } from "@/lib/workspaces/task-policy";

/** Keep task and draft return links inside the current workspace and known work filters. */
export function safeWorkReturnTo(value: unknown, workspaceId: string): string {
  const queuePath = `/workspaces/${encodeURIComponent(workspaceId)}/work`;
  if (typeof value !== "string" || value.length > 4096) return queuePath;
  const questionMark = value.indexOf("?");
  const pathname = questionMark === -1 ? value : value.slice(0, questionMark);
  if (/[\\%#\s]/.test(pathname)) return queuePath;
  if (pathname !== queuePath) {
    const taskId = pathname.startsWith(`${queuePath}/`) ? pathname.slice(queuePath.length + 1) : "";
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(taskId)) return queuePath;
  }
  const query = questionMark === -1 ? "" : value.slice(questionMark + 1);
  if (query.includes("#")) return queuePath;
  const entries = new URLSearchParams(query);
  const input = Object.create(null) as Record<string, string>;
  for (const [key, entry] of entries) {
    if (Object.hasOwn(input, key)) return queuePath;
    input[key] = entry;
  }
  try {
    const canonicalQuery = taskQueryString(parseTaskFilters(input));
    return `${pathname}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  } catch {
    return queuePath;
  }
}
