import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";

import { createDraftRepository } from "../lib/workspaces/drafts";
import { createHomeRepository } from "../lib/workspaces/home";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createTestDatabase } from "./helpers/database";

test("Prisma transaction queries never overlap on one pg connection, including relation loading", async (t) => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const actor = { id: "query-order-owner", name: "Query order owner", email: "query-order@example.test", role: "seller", emailVerified: true };
  await database.prisma.user.create({ data: actor });
  const workspace = await database.prisma.workspace.create({ data: { ownerId: actor.id, name: "Query order workspace" } });
  const draft = await createDraftRepository(database.prisma).create(actor, workspace.id, { title: "Query order draft" });

  // Observe real public driver calls rather than relying on pg's warn-once
  // behavior. Promise-based calls are how the adapter uses a transaction;
  // pool.query's internal callback calls already own a checked-out client.
  const originalQuery = Client.prototype.query;
  const active = new WeakMap<Client, number>();
  let maximumOnOneConnection = 0;
  let observedQueries = 0;
  let activeParallelProbes = 0;
  let maximumParallelConnections = 0;
  const warnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.message.startsWith("Calling client.query() when the client is already executing a query")) warnings.push(warning.message);
  };
  process.on("warning", onWarning);
  Client.prototype.query = function (this: Client, ...args: unknown[]) {
    if (args.some((value) => typeof value === "function")) return Reflect.apply(originalQuery, this, args);
    const count = (active.get(this) ?? 0) + 1;
    active.set(this, count);
    maximumOnOneConnection = Math.max(maximumOnOneConnection, count);
    observedQueries++;
    const config = args[0];
    const sql = typeof config === "string" ? config : config && typeof config === "object" && "text" in config ? config.text : "";
    const parallelProbe = typeof sql === "string" && sql.includes("parallel_connection_probe");
    if (parallelProbe) maximumParallelConnections = Math.max(maximumParallelConnections, ++activeParallelProbes);
    const finish = () => {
      active.set(this, (active.get(this) ?? 1) - 1);
      if (parallelProbe) activeParallelProbes--;
    };
    try {
      const result: unknown = Reflect.apply(originalQuery, this, args);
      assert.ok(result instanceof Promise, "Adapter queries must return their driver completion promise.");
      return result.finally(finish);
    } catch (error) { finish(); throw error; }
  } as typeof Client.prototype.query;

  try {
    const tasks = createTaskRepository(database.prisma);
    const task = await tasks.create(actor, workspace.id, {
      checklistSourceId: "01.07", listingId: draft.id, title: "Collect the master artwork",
      expectedEvidence: "Artwork reference", evidenceRequired: true, assigneeId: actor.id,
    });
    await t.test("My work options, mine filtering and task relations keep their results", async () => {
      const options = await tasks.options(actor, workspace.id);
      assert.equal(options.drafts[0]?.id, draft.id);
      const result = await tasks.list(actor, workspace.id, { view: "mine" });
      assert.deepEqual(result.tasks.map((record) => record.id), [task.id]);
      assert.equal(result.tasks[0].listing?.id, draft.id);
      assert.equal(result.tasks[0].creator.name, actor.name);
      const home = await createHomeRepository(database.prisma).get(actor, workspace.id);
      assert.equal(home.counts.tasks, 1);
      assert.equal(home.attention[0]?.id, task.id);
    });
    await t.test("parallel raw queries and Prisma relation branches share a transaction safely", async () => {
      const result = await database.prisma.$transaction(async (transaction) => {
        await Promise.all(Array.from({ length: 6 }, () => transaction.$queryRaw`SELECT pg_sleep(0.005)::text`));
        return transaction.workspaceTask.findUniqueOrThrow({
          where: { id: task.id },
          include: { creator: true, assignee: true, listing: true, workspace: true, events: true, completions: true, approvalRequest: true },
        });
      });
      assert.equal(result.creator.id, actor.id);
      assert.equal(result.assignee?.id, actor.id);
      assert.ok(result.listing);
      assert.equal(result.listing.id, draft.id);
      assert.ok(result.events.length >= 1);
    });
    await t.test("failed statements still roll back without leaking a write or poisoning the connection", async () => {
      await assert.rejects(database.prisma.$transaction(async (transaction) => {
        await transaction.listing.update({ where: { id: draft.id }, data: { title: "Must roll back" } });
        await transaction.$queryRaw`SELECT 1 / 0`;
      }));
      assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } })).title, "Query order draft");
      assert.deepEqual(await database.prisma.$transaction((transaction) => transaction.$queryRaw`SELECT 42::int AS answer`), [{ answer: 42 }]);
    });
    await t.test("separate transactions still execute concurrently on separate connections", async () => {
      let started = 0;
      let bothStarted!: () => void;
      const ready = new Promise<void>((resolve) => { bothStarted = resolve; });
      const run = () => database.prisma.$transaction(async (transaction) => {
        if (++started === 2) bothStarted();
        await ready;
        await transaction.$queryRaw`SELECT pg_sleep(0.05)::text AS parallel_connection_probe`;
      });
      await Promise.all([run(), run()]);
      assert.equal(maximumParallelConnections, 2);
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(observedQueries > 20, "Exercise the real adapter across reads, writes and relation queries.");
    assert.equal(maximumOnOneConnection, 1, "Never rely on pg's deprecated queue for one connection.");
    assert.deepEqual(warnings, []);
  } finally {
    Client.prototype.query = originalQuery;
    process.removeListener("warning", onWarning);
  }
});
