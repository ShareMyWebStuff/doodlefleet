import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createJourneyFixture, prepareEbayPilotRehearsal, ebayRehearsalScope } from "./helpers/ebay-pilot-journey";
import { ebayPilotRoute } from "./helpers/ebay-pilot-fixtures";
import { createInvitationService } from "../lib/workspaces/invitations";
register(new URL("./helpers/ebay-pilot-runtime-loader.mjs", import.meta.url));

test("PP058 the owner can reconcile the original unknown outcome after operator revocation without granting a new write", { timeout: 360_000 }, async t => {
  const fixture = await createJourneyFixture(); t.after(() => fixture.close());
  const { preview } = await prepareEbayPilotRehearsal(fixture), permission = await fixture.authorise(preview, "listing", ebayRehearsalScope(fixture)), queued = await fixture.queue(permission.saved.id);
  fixture.remote.failNext("listing", "unknown", true); const uncertain = await fixture.runAttempt(queued.saved.id); assert.equal(uncertain.status, "needs_reconciliation"); assert.equal(fixture.remote.executeCount("listing"), 1);
  await createInvitationService({ database: fixture.database.prisma, baseURL: fixture.baseURL, sendEmail: async () => {} }).revoke(fixture.owner, fixture.workspaceId, fixture.operator.id);
  assert.equal((await fixture.http.response(ebayPilotRoute + "/attempts/[attemptId]/retry", "POST", { requestKey: randomUUID() }, fixture.operator, { ...fixture.params, attemptId: uncertain.id })).status, 403);
  await fixture.http.json(ebayPilotRoute + "/attempts/[attemptId]/retry", "POST", { requestKey: randomUUID() }, fixture.owner, { ...fixture.params, attemptId: uncertain.id });
  const result = await fixture.runAttempt(uncertain.id); assert.equal(result.status, "confirmed"); assert.ok(result.confirmedAt); assert.equal(result.failureCode, null); assert.equal(fixture.remote.executeCount("listing"), 1);
  const saved = await fixture.database.prisma.ebayPilotAttempt.findUniqueOrThrow({ where: { id: uncertain.id } }); assert.equal(saved.initiatorId, fixture.operator.id); assert.equal(saved.externalReference, "158000000001");
  assert.ok(await fixture.database.prisma.ebayPilotEvent.findFirst({ where: { pilotId: saved.pilotId, subjectId: saved.id, action: "retried", actorId: fixture.owner.id } }));
  assert.equal((await fixture.http.response(ebayPilotRoute, "GET", undefined, fixture.operator, fixture.params)).status, 403); assert.equal(fixture.providerCalls(), 0);
});
