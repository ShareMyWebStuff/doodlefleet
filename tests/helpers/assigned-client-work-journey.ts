import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createAssignedClientWorkService } from "../../lib/assigned-client-work/service";
import type { AssignedWorkExport, AssignedWorkList } from "../../lib/assigned-client-work/policy";
import type { TaskRecord } from "../../lib/workspaces/tasks";
import { createAssignedWorkFixtureBase, ASSIGNED_WORK_FIXTURE_ORIGIN } from "./assigned-client-work-fixtures";
import { assignedWorkFixtureHttp } from "./assigned-client-work-http";
import { installAssignedWorkFixture } from "./assigned-client-work-runtime";
import { withDeskReturnTo } from "../../lib/assigned-client-work/links";

export const assignedWorkDeskRoute = "assigned-client-work";
export async function createAssignedWorkFixture(baseURL = ASSIGNED_WORK_FIXTURE_ORIGIN, options: { proof?: boolean } = { proof: true }) {
  const base = await createAssignedWorkFixtureBase(baseURL, options);
  try {
    const service = createAssignedClientWorkService({ database: base.database.prisma, now: base.now });
    installAssignedWorkFixture(service, base.proof?.proofService);
    const http = assignedWorkFixtureHttp(base.operator, baseURL);
    if (base.proof) await base.proof.proofService.grantView(base.cosy, base.cosyWorkspace.id, base.proof.lineId, { userId: base.operator.id, expiresAt: new Date(base.now().getTime() + 7 * 86_400_000).toISOString(), reason: "The named Operator inspects this exact buyer proof only; no approval or production authority is granted.", confirmed: true, requestKey: randomUUID() });
    const list = (query = "") => http.call<AssignedWorkList>(assignedWorkDeskRoute, "GET", {}, undefined, base.operator, query);
    return { ...base, service, http, list };
  } catch (error) { await base.close(); throw error; }
}
export type AssignedWorkFixture = Awaited<ReturnType<typeof createAssignedWorkFixture>>;

/** Normal authenticated application entry points keep every merchant identity
 * explicit. Opening or completing one task never selects a global workspace. */
export async function executeAssignedWorkJourney(fixture: AssignedWorkFixture) {
  const { http, operator, cosy, cosyWorkspace, botanicalWorkspace, hiddenWorkspace } = fixture;
  const query = "?kind=task&view=mine&q=assets&page=2";
  const initial = await fixture.list(query);
  assert.equal(initial.filteredCount, 32); assert.equal(initial.pageSize, 25); assert.equal(initial.rows.length, 7);
  assert.ok(initial.rows.every((row) => [cosyWorkspace.id, botanicalWorkspace.id].includes(row.workspaceId)));
  const first = await fixture.list("?kind=task&view=mine&q=assets"), a = initial.rows.find((row) => row.workspaceId === cosyWorkspace.id), b = first.rows.find((row) => row.workspaceId === botanicalWorkspace.id);
  assert.ok(a, "CosyHousePrints remains reachable on the second authorised result page."); assert.ok(b);
  assert.equal(a.title, b.title); assert.notEqual(a.sourceId, b.sourceId);
  const returned = new URL(withDeskReturnTo(a.href, "/service/assigned-work" + query), fixture.baseURL).searchParams.get("deskReturnTo"); assert.ok(returned); assert.ok(returned.startsWith("/service/assigned-work?"));
  const returnedQuery = new URL(returned, fixture.baseURL).searchParams;
  for (const [key, value] of new URLSearchParams(query.slice(1))) assert.equal(returnedQuery.get(key), value);
  const aTask = await http.call<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", { workspaceId: a.workspaceId, id: a.sourceId });
  const bTask = await http.call<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", { workspaceId: b.workspaceId, id: b.sourceId });
  const saved = await http.call<AssignedWorkExport>(assignedWorkDeskRoute + "/exports", "POST", {}, { filters: { kind: "task", view: "all", q: "assets", page: 2 }, requestKey: randomUUID() });
  assert.equal(saved.rowCount, 32); assert.equal(saved.merchantCount, 2);
  const beforeDownload = await http.response(assignedWorkDeskRoute + "/exports/[exportId]/download", "GET", { exportId: saved.id }); assert.equal(beforeDownload.status, 200);
  const csv = await beforeDownload.text(); assert.match(csv, /CosyHousePrints/u); assert.match(csv, /Botanical Prints/u); assert.ok(!csv.includes(hiddenWorkspace.name));
  await http.call<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { workspaceId: a.workspaceId, id: a.sourceId }, { version: aTask.task.version, evidence: "CosyHousePrints merchant supplied the correct master artwork reference; the other merchant's task is unchanged." });
  const aAfter = await fixture.tasks.get(operator, cosyWorkspace.id, a.sourceId), bAfter = await fixture.tasks.get(operator, botanicalWorkspace.id, b.sourceId);
  assert.equal(aAfter.status, "completed"); assert.equal(bAfter.status, bTask.task.status); assert.equal(bAfter.version, bTask.task.version);
  const filtered = await fixture.list(query); assert.equal(filtered.filteredCount, 31); assert.equal(filtered.filters.page, 2); assert.equal(filtered.filters.q, "assets");
  const staleTask = fixture.cosyTasks.find((row) => row.id !== a.sourceId)!;
  const stale = await http.call<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", { workspaceId: cosyWorkspace.id, id: staleTask.id });
  await fixture.invitations.revoke(cosy, cosyWorkspace.id, operator.id);
  const revoked = await fixture.list("?kind=task&view=all&q=assets");
  assert.equal(revoked.filteredCount, 16); assert.ok(revoked.rows.every((row) => row.workspaceId === botanicalWorkspace.id)); assert.ok(!JSON.stringify(revoked).includes(cosyWorkspace.id));
  const denied = await http.response("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { workspaceId: cosyWorkspace.id, id: staleTask.id }, { version: stale.task.version, evidence: "A stale already-open form cannot complete this task after revocation." }); assert.equal(denied.status, 403);
  const exportDenied = await http.response(assignedWorkDeskRoute + "/exports/[exportId]/download", "GET", { exportId: saved.id }); assert.equal(exportDenied.status, 403);
  const remaining = await http.call<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", { workspaceId: botanicalWorkspace.id, id: b.sourceId }); assert.equal(remaining.task.status, bTask.task.status);
  assert.equal((await fixture.tasks.get(operator, fixture.personalWorkspace.id, fixture.personalTask.id)).status, "open");
  assert.equal(fixture.externalCalls(), 0);
  return { initial, first, a, b, completed: aAfter, unchanged: bAfter, saved, staleTask, revoked,
    report: { mode: "fixture", authorisedMerchantsInitially: 2, inaccessibleMerchants: 1, taskRowsBefore: 32, secondPageRows: 7, cosyTaskCompleted: true, otherMerchantTaskUnchanged: true, restoredFilters: { kind: "task", view: "mine", q: "assets", page: 2 }, combinedExportRows: saved.rowCount, staleTaskWriteStatus: denied.status, revokedExportDownloadStatus: exportDenied.status, remainingMerchantRows: revoked.filteredCount, personalWorkspaceStillAccessible: true, authenticatedHandlerRequests: http.count(), externalProviderRequests: fixture.externalCalls() } };
}
