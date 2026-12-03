import assert from "node:assert/strict";
import test from "node:test";
import { assignedWorkQuery, assignedWorkCompleted, assignedWorkOverdue, parseAssignedWorkFilters } from "../lib/assigned-client-work/policy";
import { assignedWorkCsv } from "../lib/assigned-client-work/data";
import { safeDeskReturnTo, withDeskReturnTo } from "../lib/assigned-client-work/links";

test("PP041 filter URLs are canonical, bounded and preserve a merchant, assignee, date range and page", () => {
  const filters = parseAssignedWorkFilters({ merchant: "cosy-house", view: "overdue", kind: "task", assignee: "operator-1", dueFrom: "2026-12-01", dueTo: "2026-12-03", q: "T-Rex", page: "2" });
  const encoded = assignedWorkQuery(filters);
  assert.equal(encoded, "?merchant=cosy-house&kind=task&view=overdue&assignee=operator-1&dueFrom=2026-12-01&dueTo=2026-12-03&q=T-Rex&page=2");
  assert.deepEqual(parseAssignedWorkFilters(Object.fromEntries(new URLSearchParams(encoded))), filters);
  assert.equal(assignedWorkQuery(parseAssignedWorkFilters()), "");
  for (const input of [{ page: 0 }, { page: 1.5 }, { dueFrom: "2026-02-30" }, { dueFrom: "2026-12-05", dueTo: "2026-12-03" }, { view: "all_merchants" }, { kind: "buyer_address" }, { actorId: "forged" }, { merchant: ["first", "second"] }]) assert.throws(() => parseAssignedWorkFilters(input));
});

test("PP041 overdue excludes today's work and terminal decisions, and CSV cells cannot execute spreadsheet formulas", () => {
  assert.equal(assignedWorkOverdue({ kind: "task", status: "open", dueDate: "2026-12-03" }, "2026-12-03"), false);
  assert.equal(assignedWorkOverdue({ kind: "task", status: "open", dueDate: "2026-12-02" }, "2026-12-03"), true);
  assert.equal(assignedWorkOverdue({ kind: "task", status: "completed", dueDate: "2026-12-02" }, "2026-12-03"), false);
  assert.equal(assignedWorkCompleted({ kind: "approval", status: "superseded" }), true);
  assert.equal(assignedWorkCompleted({ kind: "proof", status: "changes_requested" }), false);
  const csv = assignedWorkCsv([{ id: "task:1", sourceId: "1", workspaceId: "cosy", merchantName: "CosyHousePrints", kind: "task", title: '=HYPERLINK("https://example.test")', status: "open", dueDate: null, assignee: null, nextAction: "+formula", href: "/workspaces/cosy/work/1", canAct: true, updatedAt: new Date("2026-12-03T12:00:00Z"), scopeFingerprint: "a".repeat(64) }]);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example\.test""\)"/u);
  assert.match(csv, /"'\+formula"/u);
  assert.ok(!csv.includes("scopeFingerprint"));
  assert.ok(!csv.includes("a".repeat(64)));
});

test("PP041 desk return links preserve canonical filters and reject external, ambiguous or unsupported destinations", () => {
  const desk = "/service/assigned-work?merchant=cosy&view=mine&page=2";
  assert.equal(safeDeskReturnTo(desk), desk);
  assert.equal(safeDeskReturnTo("/service/assigned-work?page=2&view=mine&merchant=cosy"), desk);
  for (const value of ["https://elsewhere.example/service/assigned-work", "//elsewhere.example/service/assigned-work", "/service/assigned-work#hidden", "/service/assigned-work?admin=true", "/service/assigned-work?merchant=cosy&merchant=other", "/dashboard", null]) assert.equal(safeDeskReturnTo(value), null);
  const result = withDeskReturnTo("/workspaces/cosy/work/item?view=mine#complete", desk), url = new URL(result, "https://desk.example");
  assert.equal(url.pathname, "/workspaces/cosy/work/item");
  assert.equal(url.searchParams.get("view"), "mine");
  assert.equal(url.searchParams.get("deskReturnTo"), desk);
  assert.equal(url.hash, "#complete");
  assert.equal(withDeskReturnTo("/workspaces/cosy/work/item?view=mine#complete", "https://elsewhere.example"), "/workspaces/cosy/work/item?view=mine#complete");
});
