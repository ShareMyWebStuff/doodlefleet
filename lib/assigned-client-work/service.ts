import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { taskToday } from "@/lib/workspaces/task-policy";
import { withAssignedClientAccess } from "./access";
import { assignedExportMeta, assignedHash, assignedJson, assignedRows, assignedWorkCsv, currentExportReadable, filterAssignedRows, type AssignedExportBinding } from "./data";
import { ASSIGNED_WORK_PAGE_SIZE, AssignedWorkError, assignedWorkCompleted, assignedWorkOverdue, parseAssignedWorkFilters, type AssignedWorkList, type AssignedWorkRow } from "./policy";

function uuid(value: unknown, field: string) { if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value)) throw new AssignedWorkError(field, "Choose a valid export reference."); return value; }
function fields(input: unknown, allowed: readonly string[]) { if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) throw new AssignedWorkError("export", "Provide only supported export fields."); return input as Record<string, unknown>; }

async function auditExport(tx: Prisma.TransactionClient, actor: { id: string; name: string }, row: { id: string; fingerprint: string; bindings: Prisma.JsonValue }, action: "assigned_work_export_prepared" | "assigned_work_export_downloaded", at: Date) {
  // Record one safe event in each represented merchant's activity history.
  // The combined snapshot, names, filters and private source data stay out of
  // audit records; the immutable export ID identifies the reviewed package.
  const bindings = row.bindings as unknown as AssignedExportBinding[];
  for (const workspaceId of [...new Set(bindings.map((binding) => binding.workspaceId))].sort()) await appendGovernanceAudit(tx, { workspaceId, actor, action, subjectType: "assigned_work_export", subjectId: row.id, version: row.fingerprint, outcome: "confirmed", at, ...(action === "assigned_work_export_prepared" ? { requestKey: row.id } : {}) });
}

export function createAssignedClientWorkService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new AssignedWorkError("time", "Use a valid server timestamp."); return at; }
  return {
    list(actor: WorkspaceActor, value?: unknown): Promise<AssignedWorkList> {
      const filters = parseAssignedWorkFilters(value);
      return withAssignedClientAccess(database, actor, async (tx, person, scopes) => {
        const at = now(), all = await assignedRows(tx, person, scopes, at), filtered = filterAssignedRows(all, filters, person.id, at), today = taskToday(at);
        const activeExports = await tx.assignedClientWorkExport.findMany({ where: { actorId: person.id, expiresAt: { gt: at } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 });
        const merchants = [...new Map(all.map((row) => [row.workspaceId, { id: row.workspaceId, name: row.merchantName }])).values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        const assignees = [...new Map(all.flatMap((row) => row.assignee ? [[row.assignee.id, row.assignee] as const] : [])).values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        const coverWorkspaceIds=new Set(scopes.filter(scope=>scope.access.role==="cover").map(scope=>scope.access.id));
        return { filters, rows: filtered.slice((filters.page - 1) * ASSIGNED_WORK_PAGE_SIZE, filters.page * ASSIGNED_WORK_PAGE_SIZE), canExport: !filtered.some(row=>coverWorkspaceIds.has(row.workspaceId)), totalCount: all.length, filteredCount: filtered.length, pageCount: Math.max(1, Math.ceil(filtered.length / ASSIGNED_WORK_PAGE_SIZE)), pageSize: ASSIGNED_WORK_PAGE_SIZE, counts: { total: all.length, open: all.filter((row) => !assignedWorkCompleted(row)).length, overdue: all.filter((row) => assignedWorkOverdue(row, today)).length, waiting: all.filter((row) => ["waiting_on_client", "awaiting_buyer"].includes(row.status)).length, completed: all.filter(assignedWorkCompleted).length }, merchants, assignees, statuses: [...new Set(all.map((row) => row.status))].sort(), exports: activeExports.filter((row) => currentExportReadable(row, all, at)).map(assignedExportMeta) };
      }, { now });
    },
    createExport(actor: WorkspaceActor, value: unknown) {
      const input = fields(value, ["filters", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), filters = { ...parseAssignedWorkFilters(input.filters), page: 1 }, fingerprint = assignedHash(filters);
      return withAssignedClientAccess(database, actor, async (tx, person, scopes) => {
        const at = now(), all = await assignedRows(tx, person, scopes, at), previous = await tx.assignedClientWorkExport.findUnique({ where: { actorId_requestKey: { actorId: person.id, requestKey } } });
        const coverWorkspaceIds=new Set(scopes.filter(scope=>scope.access.role==="cover").map(scope=>scope.access.id));
        if(filterAssignedRows(all,filters,person.id,at).some(row=>coverWorkspaceIds.has(row.workspaceId)))throw new AssignedWorkError("permission","Timed cover allows work on the named records but does not grant export permission. Filter to an independently authorised merchant before exporting.",403);
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new AssignedWorkError("requestKey", "This request key belongs to another filtered export.", 409);
          if (!currentExportReadable(previous, all, at)) throw new AssignedWorkError("permission", "This export's original access is no longer active. Generate a new export from your current authorised work.", 403);
          return assignedExportMeta(previous);
        }
        const selected = filterAssignedRows(all, filters, person.id, at), bindings: AssignedExportBinding[] = selected.map((row) => ({ id: row.id, workspaceId: row.workspaceId, scopeFingerprint: row.scopeFingerprint }));
        // Actor lock also serialises simultaneous empty exports, which have no
        // source-workspace locks to provide their request-id fence.
        await tx.$queryRaw`SELECT id FROM "user" WHERE id=${person.id} FOR UPDATE`;
        const raced = await tx.assignedClientWorkExport.findUnique({ where: { actorId_requestKey: { actorId: person.id, requestKey } } });
        if (raced) { if (raced.fingerprint !== fingerprint || !currentExportReadable(raced, all, at)) throw new AssignedWorkError("requestKey", "This export retry no longer has the same filtered scope.", 409); return assignedExportMeta(raced); }
        const row = await tx.assignedClientWorkExport.create({ data: { actorId: person.id, requestKey, fingerprint, filters: assignedJson(filters), bindings: assignedJson(bindings), snapshot: assignedJson(selected), expiresAt: new Date(at.getTime() + 60 * 60_000), createdAt: at } });
        await auditExport(tx, person, row, "assigned_work_export_prepared", at);
        return assignedExportMeta(row);
      }, { now });
    },
    export(actor: WorkspaceActor, exportId: string) {
      const id = uuid(exportId, "exportId");
      return withAssignedClientAccess(database, actor, async (tx, person, scopes) => {
        const at = now(), row = await tx.assignedClientWorkExport.findFirst({ where: { id, actorId: person.id } });
        if (!row) throw new AssignedWorkError("exportId", "Export not found for this account.", 404);
        if (row.expiresAt <= at) throw new AssignedWorkError("expiry", "This private export expired. Generate a new export from your current authorised work.", 410);
        if (!currentExportReadable(row, await assignedRows(tx, person, scopes, at), at)) throw new AssignedWorkError("permission", "A source grant or record in this combined export is no longer authorised. Generate a new export from your current service desk.", 403);
        return assignedExportMeta(row);
      }, { now });
    },
    download(actor: WorkspaceActor, exportId: string) {
      const id = uuid(exportId, "exportId");
      return withAssignedClientAccess(database, actor, async (tx, person, scopes) => {
        const at = now(), row = await tx.assignedClientWorkExport.findFirst({ where: { id, actorId: person.id } });
        if (!row) throw new AssignedWorkError("exportId", "Export not found for this account.", 404);
        if (row.expiresAt <= at) throw new AssignedWorkError("expiry", "This private export expired. Generate a new export from your current authorised work.", 410);
        if (!currentExportReadable(row, await assignedRows(tx, person, scopes, at), at)) throw new AssignedWorkError("permission", "A source grant or record in this combined export is no longer authorised. Generate a new export from your current service desk.", 403);
        if (!Array.isArray(row.snapshot)) throw new AssignedWorkError("export", "The retained export snapshot is unavailable.", 409);
        await auditExport(tx, person, row, "assigned_work_export_downloaded", at);
        return { bytes: Buffer.from(assignedWorkCsv(row.snapshot as unknown as AssignedWorkRow[]), "utf8"), filename: `assigned-client-work-${row.id}.csv`, contentType: "text/csv; charset=utf-8" };
      }, { now });
    },
  };
}
