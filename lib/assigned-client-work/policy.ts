export const ASSIGNED_WORK_PATH = "/service/assigned-work";
export const ASSIGNED_WORK_PAGE_SIZE = 25;
export type AssignedWorkKind = "task" | "approval" | "proof";
export type AssignedWorkFilters = {
  merchant: string; kind: AssignedWorkKind | ""; view: "open" | "all" | "mine" | "unassigned" | "overdue" | "waiting" | "completed";
  status: string; assignee: string; dueFrom: string; dueTo: string; q: string; page: number;
};
export class AssignedWorkError extends Error {
  constructor(readonly field: string, message: string, readonly status = 400) { super(message); this.name = "AssignedWorkError"; }
}
const filterKeys = ["merchant", "kind", "view", "status", "assignee", "dueFrom", "dueTo", "q", "page"] as const;
function text(value: unknown, field: string, maximum = 200) {
  if (typeof value !== "string" || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) throw new AssignedWorkError(field, `Choose one valid ${field} filter.`);
  return value.trim().normalize("NFC");
}
function date(value: string, field: string) {
  if (!/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u.test(value)) throw new AssignedWorkError(field, "Choose an actual calendar date.");
  const parsed = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new AssignedWorkError(field, "Choose an actual calendar date.");
  return value;
}
export function parseAssignedWorkFilters(value: unknown = {}): AssignedWorkFilters {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !(filterKeys as readonly string[]).includes(key))) throw new AssignedWorkError("filters", "Provide only supported service-desk filters.");
  const input = value as Record<string, unknown>;
  const result: AssignedWorkFilters = { merchant: "", kind: "", view: "open", status: "", assignee: "", dueFrom: "", dueTo: "", q: "", page: 1 };
  for (const field of filterKeys.filter((key) => key !== "page")) if (input[field] !== undefined && input[field] !== "") (result as Record<string, unknown>)[field] = text(input[field], field);
  if (!["", "task", "approval", "proof"].includes(result.kind)) throw new AssignedWorkError("kind", "Choose tasks, approvals, proofs or all work.");
  if (!["open", "all", "mine", "unassigned", "overdue", "waiting", "completed"].includes(result.view)) throw new AssignedWorkError("view", "Choose a supported work view.");
  if (result.status && !/^[a-z_]{1,32}$/u.test(result.status)) throw new AssignedWorkError("status", "Choose a supported status.");
  if (result.dueFrom) date(result.dueFrom, "dueFrom"); if (result.dueTo) date(result.dueTo, "dueTo");
  if (result.dueFrom && result.dueTo && result.dueFrom > result.dueTo) throw new AssignedWorkError("dueTo", "The due-date range ends on or after it starts.");
  if (input.page !== undefined && input.page !== "") {
    const page = typeof input.page === "number" ? input.page : typeof input.page === "string" && /^[1-9][0-9]*$/u.test(input.page) ? Number(input.page) : NaN;
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) throw new AssignedWorkError("page", "Choose a positive result page."); result.page = page;
  }
  return result;
}
export function assignedWorkQuery(input: AssignedWorkFilters): string {
  const filters = parseAssignedWorkFilters(input), query = new URLSearchParams();
  for (const key of filterKeys) { const value = filters[key]; if (value !== "" && !(key === "view" && value === "open") && !(key === "page" && value === 1)) query.set(key, String(value)); }
  const result = query.toString(); return result ? `?${result}` : "";
}
export type AssignedWorkRow = {
  id: string; sourceId: string; workspaceId: string; merchantName: string; kind: AssignedWorkKind; title: string; status: string;
  dueDate: string | null; assignee: { id: string; name: string } | null; nextAction: string; href: string; canAct: boolean; updatedAt: Date; scopeFingerprint: string;
};
export type AssignedWorkExport = { id: string; createdAt: Date; expiresAt: Date; rowCount: number; merchantCount: number; downloadHref: string };
export type AssignedWorkList = {
  filters: AssignedWorkFilters; rows: AssignedWorkRow[]; totalCount: number; filteredCount: number; pageCount: number; pageSize: number;
  canExport: boolean;
  counts: { total: number; open: number; overdue: number; waiting: number; completed: number };
  merchants: { id: string; name: string }[]; assignees: { id: string; name: string }[]; statuses: string[]; exports: AssignedWorkExport[];
};
export function assignedWorkCompleted(row: Pick<AssignedWorkRow, "kind" | "status">) {
  return row.kind === "task" ? row.status === "completed" : row.kind === "approval" ? row.status !== "pending" : ["approved", "cancelled"].includes(row.status);
}
export function assignedWorkOverdue(row: Pick<AssignedWorkRow, "kind" | "status" | "dueDate">, today: string) { return !assignedWorkCompleted(row) && row.dueDate !== null && row.dueDate < today; }
