import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServiceCoverWorkspace } from "../../lib/service-workload/cover-policy";
import type { ServiceWorkloadFixture } from "./service-workload-fixtures";

export const serviceCoverRoute = "workspaces/[workspaceId]/service-cover";
export async function prepareServiceWorkloadCoverFixture(fixture: ServiceWorkloadFixture, procedureVersionId: string, options: { startsAt?: string; endsAt?: string; expiresAt?: string; removeLeadMembershipBeforeCreate?: boolean } = {}) {
  const params = { workspaceId: fixture.workspaceId }, startsAt = options.startsAt ?? fixture.now().toISOString(), endsAt = options.endsAt ?? new Date(fixture.now().getTime() + 3_600_000).toISOString();
  const body = { engagementId: fixture.main.id, operatorEmail: fixture.cover.email, startsAt, endsAt, taskIds: [fixture.coverTask.id], procedureVersionIds: [procedureVersionId], handoverNote: "Read this exact handover procedure, check the selected client task and record the next safe action. No publication, buyer, billing or permission authority is delegated.", requestKey: randomUUID() };
  assert.equal((await fixture.http.response(serviceCoverRoute, "POST", body, fixture.lead, params)).status, 403, "An assigned representative still needs the merchant's explicit cover delegation.");
  const grantBody = { engagementId: fixture.main.id, userId: fixture.lead.id, taskIds: body.taskIds, procedureVersionIds: body.procedureVersionIds, expiresAt: options.expiresAt ?? new Date(fixture.now().getTime() + 7_200_000).toISOString(), requestKey: randomUUID() };
  const granted = await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute + "/lead-grants", "POST", grantBody, fixture.owner, params), leadGrant = granted.leadGrants.find(row => row.user.id === fixture.lead.id && row.taskIds.includes(fixture.coverTask.id) && !row.revokedAt); assert.ok(leadGrant);
  if (options.removeLeadMembershipBeforeCreate) await fixture.invitations.revoke(fixture.owner, fixture.workspaceId, fixture.lead.id);
  const created = await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute, "POST", body, fixture.lead, params), cover = created.covers.find(row => row.operator.id === fixture.cover.id && row.startsAt === startsAt && row.endsAt === endsAt); assert.ok(cover);
  return { body, grantBody, params, leadGrant, cover, startsAt, endsAt };
}

export async function executeServiceWorkloadCoverFixture(fixture: ServiceWorkloadFixture, procedureVersionId: string) {
  const covered = await prepareServiceWorkloadCoverFixture(fixture, procedureVersionId), params = { workspaceId: fixture.workspaceId, id: fixture.coverTask.id };
  const selected = await fixture.http.json<{ task: { id: string; version: number; listing: unknown } }>("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, params); assert.equal(selected.task.id, fixture.coverTask.id); assert.equal(selected.task.listing, null);
  const unavailable = await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, { ...params, id: fixture.excludedTask.id }); assert.ok([403, 404].includes(unavailable.status));
  fixture.setTime(covered.endsAt);
  const stale = await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "PATCH", { version: selected.task.version, status: "in_progress", nextAction: "Expired cover must not save this already-open form." }, fixture.cover, params); assert.equal(stale.status, 403);
  const other = await fixture.http.json<{ task: { id: string } }>("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, { workspaceId: fixture.foreign.workspaceId, id: fixture.foreignTask.id }); assert.equal(other.task.id, fixture.foreignTask.id);
  return { selectedCoverTaskCount: 1, unselectedTaskDenied: true, expiredCoverFormStatus: stale.status, independentSecondMerchantGrantRetained: true };
}
