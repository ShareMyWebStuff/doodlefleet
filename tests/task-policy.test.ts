import assert from "node:assert/strict";
import test from "node:test";

import { isTaskOverdue, taskToday } from "../lib/workspaces/task-policy";
import { safeWorkReturnTo } from "../lib/workspaces/work-links";

test("task calendar dates follow Europe/London through summer and winter midnight", () => {
  assert.equal(taskToday(new Date("2026-06-30T22:59:59Z")), "2026-06-30");
  assert.equal(taskToday(new Date("2026-06-30T23:00:00Z")), "2026-07-01");
  assert.equal(taskToday(new Date("2026-12-01T23:59:59Z")), "2026-12-01");
  assert.equal(taskToday(new Date("2026-12-02T00:00:00Z")), "2026-12-02");
});

test("due today stays current until the next London calendar day", () => {
  const due = { dueDate: "2026-07-01", status: "open" as const };
  assert.equal(isTaskOverdue(due, new Date("2026-07-01T00:00:00Z")), false);
  assert.equal(isTaskOverdue(due, new Date("2026-07-01T22:59:59Z")), false);
  assert.equal(isTaskOverdue(due, new Date("2026-07-01T23:00:00Z")), true);
});

test("completed and undated tasks are excluded from overdue across all active statuses", () => {
  const now = new Date("2026-07-01T10:00:00Z");
  assert.equal(isTaskOverdue({ dueDate: "2026-06-30", status: "completed" }, now), false);
  assert.equal(isTaskOverdue({ dueDate: null, status: "open" }, now), false);
  for (const status of ["open", "in_progress", "waiting_on_client", "blocked"] as const) {
    assert.equal(isTaskOverdue({ dueDate: "2026-06-30", status }, now), true);
    assert.equal(isTaskOverdue({ dueDate: "2026-07-01", status }, now), false);
    assert.equal(isTaskOverdue({ dueDate: "2026-07-02", status }, now), false);
  }
});

test("task return links keep authorised workspace context and known work filters", () => {
  const workspaceId = "8bbc326b-e2f2-4bec-a797-64f31faeb489";
  const queue = `/workspaces/${workspaceId}/work`;
  const task = `${queue}/650027db-7ff6-4603-a16a-8f30597df5e6`;
  assert.equal(safeWorkReturnTo(queue, workspaceId), queue);
  assert.equal(safeWorkReturnTo(`${queue}?view=mine&status=in_progress`, workspaceId), `${queue}?view=mine&status=in_progress`);
  assert.equal(safeWorkReturnTo(`${task}?view=waiting&dueFrom=2026-07-01`, workspaceId), `${task}?view=waiting&dueFrom=2026-07-01`);
  for (const input of [
    undefined, [queue], "https://untrusted.example.test", "//untrusted.example.test",
    "/workspaces/another-workspace/work", `${queue}/../people`, `${queue}/%2e%2e`,
    `${queue}#other`, `${queue}\r\n`, `${queue}?view=mine#other`,
    `${queue}?view=mine&view=all`, `${queue}?redirect=https://untrusted.example.test`,
    `${queue}?status=unknown`, `${queue}?dueFrom=2026-02-30`,
    `${queue}?dueFrom=2026-07-02&dueTo=2026-07-01`,
  ]) assert.equal(safeWorkReturnTo(input, workspaceId), queue);
});
