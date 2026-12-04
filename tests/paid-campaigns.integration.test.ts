import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { PaidCampaignDetail } from "../lib/paid-campaigns/policy";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createHomeRepository } from "../lib/workspaces/home";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createPaidCampaignFixture, executePaidCampaignJourney } from "./helpers/paid-campaign-journey";
import { paidCampaignDetailRoute, paidCampaignRoute } from "./helpers/paid-campaign-http";
import { etsyRawTransaction, receiptFixtureIds, receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";

register(new URL("./helpers/paid-campaign-runtime-loader.mjs", import.meta.url));
test("PP055 exact paid-plan authority and actual source evidence control budgets, attribution and assigned review work", { timeout: 360_000 }, async (t) => {
  const fixture = await createPaidCampaignFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executePaidCampaignJourney>>;
  await t.test("GBP30 actual spend leaves GBP14 after two costed orders, cumulative52 creates one cap task and only a new exact75 approval raises the limit", async () => { journey = await executePaidCampaignJourney(fixture); });
  if (!journey) return;
  const params = { campaignId: journey.campaignId };
  await t.test("stable spend facts are immutable and replayed snapshots, malformed amounts and mixed aggregate/charge series cannot inflate spend", async () => {
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/spend", "POST", { ...journey.spend30, amountMinor: 3100, requestKey: randomUUID() }, fixture.operator, params)).status, 409);
    for (const amountMinor of [-1, 0.5]) assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/spend", "POST", { ...journey.spend30, reference: "INVALID-AMOUNT-" + amountMinor, amountMinor, requestKey: randomUUID() }, fixture.operator, params)).status, 400);
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/spend", "POST", { ...journey.spend30, kind: "incremental", reference: "UNDERLYING-CHARGE-DO-NOT-DOUBLE-COUNT", amountMinor: 100, requestKey: randomUUID() }, fixture.operator, params)).status, 400);
    const report = await fixture.report(journey.campaignId); assert.equal(report.actualSpendMinor, 5200); assert.equal(report.spendRows.filter((row) => row.included).length, 1); assert.equal(await fixture.database.prisma.paidCampaignSpend.count({ where: { campaignId: journey.campaignId } }), 2);
  });
  await t.test("a historical cutoff reconstructs prior observations without rewriting current breach history", async () => {
    const before = await fixture.database.prisma.paidCampaignBreach.findMany({ where: { campaignId: journey.campaignId }, orderBy: { id: "asc" } }), historical = await fixture.report(journey.campaignId, { cutoff: journey.firstCutoff });
    assert.equal(historical.actualSpendMinor, 3000); assert.equal(historical.contributionBeforeAdvertisingMinor, 4400); assert.equal(historical.contributionAfterAdvertisingMinor, 1400); assert.equal(historical.evaluationCurrent, false); assert.equal(historical.range.timeZone, "Europe/London"); assert.equal(historical.cutoff, journey.firstCutoff);
    assert.deepEqual(await fixture.database.prisma.paidCampaignBreach.findMany({ where: { campaignId: journey.campaignId }, orderBy: { id: "asc" } }), before);
  });
  await t.test("an unrelated same-shop receipt and a line from another receipt cannot be claimed as promoted-listing conversions", async () => {
    const before = await fixture.database.prisma.paidCampaignAttribution.count({ where: { campaignId: journey.campaignId } });
    assert.ok([400, 404].includes((await fixture.http.response(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "UNRELATED-SAME-SHOP-ORDER", orderId: fixture.first.order.id, lineId: fixture.first.lines[0].id, receiptReference: fixture.first.order.receiptId, reportedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params)).status));
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "WRONG-RECEIPT-LINE", lineId: journey.outside.order.lines[0].id, reportedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params)).status, 400); assert.equal(await fixture.database.prisma.paidCampaignAttribution.count({ where: { campaignId: journey.campaignId } }), before);
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "PP055-IMPOSSIBLE-EARLY-CONVERSION", reportedAt: "2026-12-03T12:25:00.000Z", requestKey: randomUUID() }, fixture.operator, params);
    const impossible = (await fixture.report(journey.campaignId)).attributions.find(row => row.reference === "PP055-IMPOSSIBLE-EARLY-CONVERSION"); assert.ok(impossible); assert.equal(impossible.included, false); assert.match(impossible.reason, /before.*purchase/iu);
  });
  await t.test("missing actual production cost and unmatched source evidence remain incomplete instead of becoming zero profit", async () => {
    fixture.tick(60_000); const incomplete = await fixture.addOrder("38155004", "48155004", "2026-12-03T12:50:00.000Z", false);
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "PP055-UNCOSTED-CONVERSION", orderId: incomplete.order.order.id, lineId: incomplete.order.lines[0].id, receiptReference: incomplete.order.order.receiptId, reportedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params);
    let report = await fixture.report(journey.campaignId); assert.equal(report.uncostedOrderCount, 1); assert.equal(report.complete, false); assert.equal(report.contributionBeforeAdvertisingMinor, null); assert.equal(report.contributionAfterAdvertisingMinor, null); assert.equal(report.knownCostedContributionMinor, 4400); assert.ok(report.attributions.some((row) => row.orderId === incomplete.order.order.id && row.missing.some((missing) => missing.category === "supplier_production")));
    const historical = await fixture.report(journey.campaignId, { cutoff: journey.finalReport.cutoff }); assert.equal(historical.contributionBeforeAdvertisingMinor, 4400);
    await fixture.actual(incomplete.order.order.id, "PP055-38155004-LATE-PRODUCTION", "supplier_production", 1400, { occurredAt: "2026-12-03T12:51:00.000Z" }); report = await fixture.report(journey.campaignId); assert.equal(report.uncostedOrderCount, 0); assert.equal(report.contributionBeforeAdvertisingMinor, 6600); assert.equal(report.contributionAfterAdvertisingMinor, 1400);
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/attributions", "POST", { source: "Fixture unmatched conversion export", reference: "PP055-UNMATCHED-CONVERSION", receiptReference: "UNKNOWN-FIXTURE-RECEIPT", touchAt: fixture.dates.touch, reportedAt: fixture.now().toISOString(), evidence: "The platform report explicitly attributes the complete receipt reference, but it has not yet been matched to a shop order.", requestKey: randomUUID() }, fixture.operator, params);
    report = await fixture.report(journey.campaignId); assert.equal(report.complete, false); assert.equal(report.contributionAfterAdvertisingMinor, null); assert.ok(report.attributions.some((row) => row.status === "unmatched" && row.reference === "PP055-UNMATCHED-CONVERSION"));
  });
  await t.test("an explicit line in a mixed basket cannot acquire the entire basket's contribution", async () => {
    fixture.tick(60_000); const raw = structuredClone(journey.first.raw), purchaseAt = Date.parse("2026-12-03T12:40:00.000Z"), seconds = Math.floor(purchaseAt / 1000); raw.receipt_id = 38155006; raw.created_timestamp = seconds; raw.create_timestamp = seconds; raw.update_timestamp = seconds + 60; raw.updated_timestamp = seconds + 60;
    raw.transactions[0] = { ...raw.transactions[0], transaction_id: 48155006, receipt_id: 38155006, create_timestamp: seconds, created_timestamp: seconds, paid_timestamp: seconds + 10 };
    const unrelated = etsyRawTransaction({ id: "48155007", receiptId: "38155006", listingId: receiptFixtureIds.kingfisherListing, productId: receiptFixtureIds.kingfisherA4, sku: fixture.catalogue.a4.sku, title: "Another individually sold Kingfisher listing", quantity: 1, priceMinor: 4000 }); unrelated.create_timestamp = seconds; unrelated.created_timestamp = seconds; unrelated.paid_timestamp = seconds + 10; unrelated.shipping_cost.amount = "0"; raw.transactions.push(unrelated); for (const amount of [raw.total_price, raw.subtotal, raw.grandtotal]) amount.amount = "8000";
    const order = await fixture.ingest(raw); await fixture.transactions.synchronize(fixture.owner, fixture.workspaceId, { shopId: fixture.shop.id, orderId: order.order.id, requestKey: randomUUID() }); await fixture.actual(order.order.id, "PP055-MIXED-PRODUCTION", "supplier_production", 2800); await fixture.actual(order.order.id, "PP055-MIXED-POSTAGE", "supplier_postage", 0); await fixture.actual(order.order.id, "PP055-MIXED-FEE", "marketplace_fee", 800);
    const promoted = order.lines.find((line) => line.externalListingId === fixture.live.job.externalListingId), other = order.lines.find((line) => line.id !== promoted?.id); assert.ok(promoted); assert.ok(other);
    assert.ok([400, 404].includes((await fixture.http.response(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "PP055-MIXED-WRONG-ANCHOR", orderId: order.order.id, lineId: other.id, receiptReference: order.order.receiptId, reportedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params)).status));
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/attributions", "POST", { ...journey.firstAttribution, reference: "PP055-MIXED-PROMOTED-LINE", orderId: order.order.id, lineId: promoted.id, receiptReference: order.order.receiptId, reportedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params);
    const row = (await fixture.report(journey.campaignId)).attributions.find((item) => item.reference === "PP055-MIXED-PROMOTED-LINE"); assert.ok(row); assert.equal(row.complete, false); assert.equal(row.contributionMinor, null); assert.ok(row.missing.some(item => item.category === "shared_cost_allocation" && /line|basket|allocat/iu.test(item.reason)));
    const wholeOrder = { ...journey.firstAttribution, reference: "PP055-MIXED-EXPLICIT-WHOLE-RECEIPT", orderId: order.order.id, lineId: undefined, receiptReference: order.order.receiptId, touchAt: "2026-12-03T12:21:00.000Z", reportedAt: fixture.now().toISOString(), evidence: "", requestKey: randomUUID() };
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/attributions", "POST", wholeOrder, fixture.operator, params)).status, 400, "Whole-order attribution requires explicit source evidence rather than silently using line authority.");
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/attributions", "POST", { ...wholeOrder, evidence: "The fixture platform export explicitly credits this complete two-line receipt to the campaign; this is a retained whole-receipt claim, not an inferred line allocation.", requestKey: randomUUID() }, fixture.operator, params);
    const whole = (await fixture.report(journey.campaignId)).attributions.find((item) => item.reference === wholeOrder.reference); assert.ok(whole); assert.equal(whole.included, true); assert.equal(whole.complete, true); assert.equal(whole.contributionMinor, 4400);
  });
  await t.test("a stale cap preview cannot authorise a newer proposal and an unapproved draft cannot raise the effective limit", async () => {
    let current = await fixture.state(journey.campaignId); current = await fixture.save(current, { capMinor: 10000 }); const requested = await fixture.request(current), approval = requested.revision.approval; assert.ok(approval);
    current = await fixture.save(requested, { capMinor: 9000 }); assert.equal(current.approved?.content.capMinor, 7500);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: approval.titleVersion, decision: "approved", reason: "This stale preview must not authorise the revised cap." }, fixture.owner, { id: approval.id })).status, 409);
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/launch", "POST", { ...journey.launchBody, revision: current.revision.number, fingerprint: current.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, params)).status, 409); assert.equal((await fixture.state(journey.campaignId)).approved?.content.capMinor, 7500);
  });
  let currentReviewTask = "";
  await t.test("a new breach after recovery creates one occurrence, and generic task completion cannot clear the breach or pause an advert", async () => {
    fixture.setTime("2026-12-03T16:00:00.000Z"); const spend80 = { ...journey.spend52, reference: "PP055-SPEND-SNAPSHOT-80", amountMinor: 8000, periodEndAt: "2026-12-03T15:55:00.000Z", reportedAt: "2026-12-03T15:56:00.000Z", requestKey: randomUUID() }; await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/spend", "POST", spend80, fixture.operator, params);
    let report = await fixture.report(journey.campaignId), active = report.breaches.filter((row) => row.status === "open" && row.kind === "cap"); assert.equal(active.length, 1); assert.notEqual(active[0].id, journey.breach.id); assert.equal(active[0].occurrence, journey.breach.occurrence + 1); currentReviewTask = active[0].taskId;
    const tasks = createTaskRepository(fixture.database.prisma, { now: fixture.now }); let task = await tasks.get(fixture.operator, fixture.workspaceId, currentReviewTask); assert.equal(task.paidCampaign?.campaignId, journey.campaignId);
    task = await tasks.update(fixture.owner, fixture.workspaceId, task.id, { version: task.version, assigneeId: fixture.owner.id }); assert.equal((await fixture.report(journey.campaignId)).breaches.find(item => item.taskId === task.id)?.assigneeId, fixture.owner.id);
    task = await tasks.update(fixture.owner, fixture.workspaceId, task.id, { version: task.version, assigneeId: null }); const unassigned = (await fixture.report(journey.campaignId)).breaches.find(item => item.taskId === task.id); assert.equal(unassigned?.assigneeId, null); assert.equal(unassigned?.assigneeName, "Unassigned");
    task = await tasks.update(fixture.owner, fixture.workspaceId, task.id, { version: task.version, assigneeId: fixture.operator.id });
    await assert.rejects(tasks.complete(fixture.operator, fixture.workspaceId, task.id, { version: task.version, evidence: "A generic completion cannot resolve the underlying cap breach." }), (error: unknown) => error instanceof Error && "status" in error && error.status === 403);
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/evaluate", "POST", { requestKey: randomUUID() }, fixture.operator, params); report = await fixture.report(journey.campaignId); active = report.breaches.filter((row) => row.status === "open" && row.kind === "cap"); assert.equal(active.length, 1); assert.equal(active[0].taskId, currentReviewTask); assert.equal(active[0].taskStatus, "blocked"); assert.equal(report.criteria.cap.status, "breached"); assert.equal(report.externallyPaused, false);
  });
  await t.test("another workspace and platform Admin cannot inspect private creative, spend evidence or authorise this plan", async () => {
    for (const actor of [fixture.stranger, fixture.admin, fixture.intake, null]) {
      assert.ok([401, 403, 404].includes((await fixture.http.response(paidCampaignDetailRoute, "GET", undefined, actor, params)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(paidCampaignDetailRoute + "/report", "GET", undefined, actor, params)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(paidCampaignDetailRoute + "/revisions/[revision]/creative", "GET", undefined, actor, { ...params, revision: String(journey.approved.number) })).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(paidCampaignDetailRoute + "/spend", "POST", { ...journey.spend52, requestKey: randomUUID() }, actor, params)).status));
    }
    assert.equal((await fixture.http.response(paidCampaignRoute, "POST", { title: "Cannot use another merchant shop", shopId: fixture.foreignShop.id, content: fixture.content, requestKey: randomUUID() }, fixture.owner)).status, 404);
    const narrow = await fixture.http.json(paidCampaignDetailRoute + "/report", "GET", undefined, fixture.operator, params); for (const value of [...receiptPrivateSentinels, "PRIVATE_SECOND_ADDRESS", "PRIVATE_CITY", "PRIVATE_POSTCODE", "buyer_email", "personalisation", "X-Amz-Signature"]) assert.ok(!JSON.stringify(narrow).includes(value));
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/report", "GET", undefined, fixture.otherOperator, params)).status, 403, "A separate shop-finance grant cannot grant campaign access.");
  });
  await t.test("revoking the campaign grant blocks an open spend form and review task while personal workspace access survives", async () => {
    const tasks = createTaskRepository(fixture.database.prisma, { now: fixture.now }), task = await tasks.get(fixture.operator, fixture.workspaceId, currentReviewTask), grants = await fixture.state(journey.campaignId), grant = grants.grants.find((item) => item.userId === fixture.operator.id && !item.revokedAt); assert.ok(grant);
    await fixture.http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/grants", "DELETE", { grantId: grant.id, requestKey: randomUUID() }, fixture.owner, params);
    assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/report", "GET", undefined, fixture.operator, params)).status, 403); assert.equal((await fixture.http.response(paidCampaignDetailRoute + "/spend", "POST", { ...journey.spend52, reference: "STALE-OPEN-FORM", requestKey: randomUUID() }, fixture.operator, params)).status, 403);
    await assert.rejects(tasks.get(fixture.operator, fixture.workspaceId, task.id)); await assert.rejects(tasks.reopen(fixture.operator, fixture.workspaceId, task.id, { version: task.version }));
    assert.ok(!(await tasks.list(fixture.operator, fixture.workspaceId)).tasks.some((item) => item.id === task.id)); assert.ok(!(await createHomeRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.operator, fixture.workspaceId)).attention.some((item) => item.kind === "task" && item.id === task.id));
    assert.equal((await fixture.state(journey.campaignId, fixture.operator)).report, null); const personalWorkspace = await resolvePersonalWorkspace(fixture.database.prisma, fixture.operator); assert.ok((await createDraftRepository(fixture.database.prisma).create(fixture.operator, personalWorkspace.id, { title: "Personal drafts remain independent of a revoked paid-campaign grant" })).id); fixture.assertNoPaidExternalWrites();
  });
});
