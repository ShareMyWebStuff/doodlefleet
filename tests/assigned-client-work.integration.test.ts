import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { AssignedWorkExport, AssignedWorkList } from "../lib/assigned-client-work/policy";

register(new URL("./helpers/assigned-client-work-runtime-loader.mjs", import.meta.url));

test("PP041 joins only currently authorised merchant work and keeps two-tab writes and saved exports scoped", { timeout: 240_000 }, async (t) => {
  const { createAssignedWorkFixture, executeAssignedWorkJourney } = await import("./helpers/assigned-client-work-journey");
  const fixture = await createAssignedWorkFixture(undefined, { proof: true }); t.after(fixture.close);
  const { http, operator, cosy, outsider, admin, cosyWorkspace, botanicalWorkspace, hiddenWorkspace, proof } = fixture;
  assert.ok(proof); assert.ok(fixture.proofVersionId);

  await t.test("grants and source permissions apply before counts, merchant/assignee options, filters and pagination", async () => {
    const all = await fixture.list("?view=all");
    assert.deepEqual(new Set(all.merchants.map((row) => row.id)), new Set([cosyWorkspace.id, botanicalWorkspace.id]));
    assert.ok(all.totalCount >= 34); assert.ok(!JSON.stringify(all).includes(hiddenWorkspace.id)); assert.ok(!JSON.stringify(all).includes(hiddenWorkspace.name));
    assert.ok(!all.rows.some((row) => row.workspaceId === fixture.personalWorkspace.id));
    const page1 = await fixture.list("?kind=task&view=mine&q=assets"), page2 = await fixture.list("?kind=task&view=mine&q=assets&page=2");
    assert.equal(page1.filteredCount, 32); assert.equal(page2.filteredCount, 32); assert.equal(page1.rows.length, 25); assert.equal(page2.rows.length, 7);
    assert.equal(new Set([...page1.rows, ...page2.rows].map((row) => row.id)).size, 32);
    const hidden = await fixture.list("?view=all&q=PP041-HIDDEN"); assert.equal(hidden.filteredCount, 0); assert.deepEqual(hidden.rows, []); assert.equal(hidden.totalCount, all.totalCount);
    assert.ok(!hidden.merchants.some((row) => row.id === hiddenWorkspace.id));
    const filtered = await http.response("assigned-client-work", "GET", {}, undefined, operator, `?merchant=${hiddenWorkspace.id}`);
    if (filtered.status === 200) { const data = await filtered.json() as AssignedWorkList; assert.equal(data.filteredCount, 0); assert.deepEqual(data.rows, []); assert.ok(!JSON.stringify(data).includes(hiddenWorkspace.name)); }
    else assert.ok([400, 403, 404].includes(filtered.status));
  });

  await t.test("desk records link to canonical existing merchant tasks and deduplicate their approval work item", async () => {
    const all = await fixture.list("?kind=approval&view=all");
    const approvalRows = all.rows.filter((row) => row.kind === "approval" && row.sourceId === fixture.approval.id);
    assert.equal(approvalRows.length, 1);
    assert.ok(!all.rows.some((row) => row.kind === "task" && row.sourceId === fixture.approval.taskId));
    assert.ok(approvalRows[0].href.includes(`/workspaces/${cosyWorkspace.id}/approvals/${fixture.approval.id}`));
    const a = fixture.cosyTasks[0], b = fixture.botanicalTasks[0];
    const cross = await http.response("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { workspaceId: botanicalWorkspace.id, id: a.id }, { version: a.version, evidence: "A task cannot be completed in another merchant context." }); assert.equal(cross.status, 404);
    const forged = await http.response("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { workspaceId: cosyWorkspace.id, id: a.id }, { version: a.version, evidence: "The workspace selected in another tab cannot replace this action context.", workspaceId: botanicalWorkspace.id, id: b.id }); assert.equal(forged.status, 400);
    assert.equal((await fixture.tasks.get(operator, cosyWorkspace.id, a.id)).status, "open"); assert.equal((await fixture.tasks.get(operator, botanicalWorkspace.id, b.id)).status, "open");
  });

  await t.test("an explicitly granted proof is view-only, including its private preview path", async () => {
    const context = { workspaceId: cosyWorkspace.id, lineId: proof.lineId, versionId: fixture.proofVersionId! };
    const data = await http.call<Record<string, unknown>>("workspaces/[workspaceId]/proofs/[lineId]", "GET", context);
    assert.equal(data.readOnly, true);
    const text = JSON.stringify(data);
    for (const privateValue of ["Elodie", "1 Example Street", "SW1A 1AA", "psk_live_", "X-Amz-Signature", "private-render-fixture"]) assert.ok(!text.includes(privateValue));
    const preview = await http.response("workspaces/[workspaceId]/proofs/[lineId]/versions/[versionId]/preview", "GET", context); assert.equal(preview.status, 200); assert.match(preview.headers.get("content-type") ?? "", /^image\/png/u); assert.ok((await preview.arrayBuffer()).byteLength > 100);
    const production = await http.response("workspaces/[workspaceId]/proofs/[lineId]/versions/[versionId]/production", "GET", context); assert.equal(production.status, 403);
    const attempts = {
      generate: { expectedVersion: 1, revisionReason: "A viewing grant cannot generate a buyer production correction." },
      share: { versionId: context.versionId, expiresInHours: 48, channel: "manual_share", reference: "A viewing grant cannot prepare a buyer consent link.", confirmed: true },
      reopen: { expectedVersion: 1, reason: "A viewing grant cannot reopen a buyer correction." },
      decision: { decision: "approved", versionId: context.versionId },
    };
    for (const [action, body] of Object.entries(attempts)) {
      const denied = await http.response(`workspaces/[workspaceId]/proofs/[lineId]/${action}`, "POST", context, { ...body, requestKey: randomUUID() }); assert.equal(denied.status, 403, action);
    }
    const rows = await fixture.list("?kind=proof&view=all"); assert.equal(rows.filteredCount, 1); assert.equal(rows.rows[0].canAct, false); assert.ok(rows.rows[0].href.includes(`/workspaces/${cosyWorkspace.id}/proofs/${proof.lineId}`));
  });

  await t.test("specific proof-grant revocation denies a previously issued private preview and saved proof export", async () => {
    const saved = await http.call<AssignedWorkExport>("assigned-client-work/exports", "POST", {}, { filters: { kind: "proof", view: "all" }, requestKey: randomUUID() }); assert.equal(saved.rowCount, 1);
    const grant = await fixture.database.prisma.buyerProofViewGrant.findFirstOrThrow({ where: { workspaceId: cosyWorkspace.id, lineId: proof.lineId, userId: operator.id, revokedAt: null } });
    await http.call("workspaces/[workspaceId]/proofs/[lineId]/viewers/[grantId]/revoke", "POST", { workspaceId: cosyWorkspace.id, lineId: proof.lineId, grantId: grant.id }, { reason: "The merchant ended this exact proof-view assignment.", requestKey: randomUUID() }, cosy);
    assert.equal((await http.response("workspaces/[workspaceId]/proofs/[lineId]", "GET", { workspaceId: cosyWorkspace.id, lineId: proof.lineId })).status, 403);
    assert.equal((await http.response("workspaces/[workspaceId]/proofs/[lineId]/versions/[versionId]/preview", "GET", { workspaceId: cosyWorkspace.id, lineId: proof.lineId, versionId: fixture.proofVersionId! })).status, 403);
    assert.equal((await fixture.list("?kind=proof&view=all")).filteredCount, 0);
    assert.equal((await http.response("assigned-client-work/exports/[exportId]/download", "GET", { exportId: saved.id })).status, 403);
    assert.equal((await fixture.list("?kind=task&view=all&q=assets")).filteredCount, 32);
    await proof.proofService.grantView(cosy, cosyWorkspace.id, proof.lineId, { userId: operator.id, expiresAt: new Date(fixture.now().getTime() + 7 * 86_400_000).toISOString(), reason: "A new explicit proof viewing assignment after the earlier grant ended.", confirmed: true, requestKey: randomUUID() });
    assert.equal((await http.response("assigned-client-work/exports/[exportId]/download", "GET", { exportId: saved.id })).status, 403, "A new proof grant cannot revive a previously generated export's original authority.");
  });

  let result!: Awaited<ReturnType<typeof executeAssignedWorkJourney>>;
  await t.test("two similarly named merchant tasks remain independent, then membership revocation removes rows and denies stale forms and combined downloads", async () => {
    result = await executeAssignedWorkJourney(fixture);
    const context = { workspaceId: cosyWorkspace.id, lineId: proof.lineId, versionId: fixture.proofVersionId! };
    assert.equal((await http.response("workspaces/[workspaceId]/proofs/[lineId]", "GET", context)).status, 403);
    assert.equal((await http.response("workspaces/[workspaceId]/proofs/[lineId]/versions/[versionId]/preview", "GET", context)).status, 403);
    const fresh = await http.call<AssignedWorkExport>("assigned-client-work/exports", "POST", {}, { filters: { kind: "task", view: "all", q: "assets" }, requestKey: randomUUID() }); assert.equal(fresh.rowCount, 16); assert.equal(fresh.merchantCount, 1);
    const download = await http.response("assigned-client-work/exports/[exportId]/download", "GET", { exportId: fresh.id }); assert.equal(download.status, 200); assert.ok(!(await download.text()).includes(cosyWorkspace.name));
  });

  await t.test("a new invitation does not revive an old combined export and ungranted users cannot enumerate or download it", async () => {
    await fixture.invite(cosy, cosyWorkspace.id);
    assert.equal((await fixture.list("?kind=task&view=all&q=assets")).filteredCount, 32);
    assert.equal((await fixture.list("?kind=proof&view=all")).filteredCount, 0, "A new membership cannot revive an older named proof viewing assignment.");
    assert.equal((await http.response("workspaces/[workspaceId]/proofs/[lineId]/versions/[versionId]/preview", "GET", { workspaceId: cosyWorkspace.id, lineId: proof.lineId, versionId: fixture.proofVersionId! })).status, 403);
    assert.equal((await http.response("assigned-client-work/exports/[exportId]/download", "GET", { exportId: result.saved.id })).status, 403);
    assert.equal((await http.response("assigned-client-work", "GET", {}, undefined, null)).status, 401);
    for (const actor of [outsider, admin]) {
      const response = await http.response("assigned-client-work", "GET", {}, undefined, actor);
      if (response.status === 200) { const data = await response.json() as AssignedWorkList; assert.deepEqual(data.rows, []); assert.equal(data.totalCount, 0); assert.deepEqual(data.merchants, []); } else assert.equal(response.status, 403);
      assert.ok([403, 404].includes((await http.response("assigned-client-work/exports/[exportId]/download", "GET", { exportId: result.saved.id }, undefined, actor)).status));
    }
    assert.equal((await http.response("assigned-client-work/exports", "POST", {}, { filters: {}, requestKey: randomUUID() }, operator, "", "https://untrusted.example.test")).status, 403);
    assert.equal(fixture.externalCalls(), 0);
  });
});
