import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

import { AccessDeniedError } from "../lib/auth/access-policy";
import { createResourceRepository, ResourceError } from "../lib/data/resources";
import { createTestDatabase } from "./helpers/database";

const migrationName = "20261201113000_personal_workspaces";
const sellerA = { id: "legacy-seller-a", role: "seller", emailVerified: true };
const sellerB = { id: "legacy-seller-b", role: "seller", emailVerified: true };
const historicalAdmin = { id: "historical-owner", role: "admin", emailVerified: true };
const isForeignKeyError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23503");

test("PP-002 migrates actual legacy records without changing their identities, data or relationships", async (t) => {
  const fixture = await createTestDatabase({ migrateThrough: "20261201083545_shop_enquiries" });
  t.after(() => fixture.close());
  const { pool, prisma } = fixture;

  // These writes deliberately use the actual schema before PP-002. In
  // particular, no workspace column or new Prisma delegate is used to seed it.
  for (const [id, role] of [
    [sellerA.id, "seller"], [sellerB.id, "seller"], [historicalAdmin.id, "seller"],
    ["empty-legacy-seller", "seller"], ["admin-without-records", "admin"],
  ]) {
    await pool.query('INSERT INTO "user" (id, name, email, role, "emailVerified") VALUES ($1,$1,$2,$3,true)', [id, `${id}@example.test`, role]);
  }
  const createdAt = "2025-03-04T05:06:07.123456Z";
  const updatedAt = "2026-01-02T03:04:05.654321Z";
  for (const [id, ownerId, title, status] of [
    ["legacy-draft-a", sellerA.id, "Existing botanical draft", "draft"],
    ["legacy-active-a", sellerA.id, "Published print", "active"],
    ["legacy-listing-b", sellerB.id, "Seller B archived print", "archived"],
    ["historical-listing", historicalAdmin.id, "Former seller's draft", "draft"],
  ]) {
    await pool.query("INSERT INTO listings (id,owner_id,title,status,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6)", [id, ownerId, title, status, createdAt, updatedAt]);
  }
  for (const [id, ownerId, name] of [
    ["legacy-shop-a", sellerA.id, "Seller A shop"],
    ["legacy-shop-b", sellerB.id, "Seller B shop"],
    ["historical-shop", historicalAdmin.id, "Former seller shop"],
  ]) {
    await pool.query("INSERT INTO shops (id,owner_id,name,created_at,updated_at) VALUES ($1,$2,$3,$4,$5)", [id, ownerId, name, createdAt, updatedAt]);
  }
  for (const [id, ownerId, shopId, listingId, reference, status] of [
    ["legacy-order-a", sellerA.id, "legacy-shop-a", "legacy-draft-a", "REF-A-001", "fulfilled"],
    ["legacy-unlinked-order", sellerA.id, "legacy-shop-a", null, "REF-A-NO-LISTING", "pending"],
    ["legacy-order-b", sellerB.id, "legacy-shop-b", "legacy-listing-b", "REF-B-002", "cancelled"],
    ["historical-order", historicalAdmin.id, "historical-shop", "historical-listing", "REF-HISTORY", "pending"],
  ]) {
    await pool.query("INSERT INTO orders (id,owner_id,shop_id,listing_id,reference,status,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id, ownerId, shopId, listingId, reference, status, createdAt, updatedAt]);
  }
  for (const [id, ownerId, shopId, externalShopId] of [
    ["legacy-connection-a", sellerA.id, "legacy-shop-a", "000123-A"],
    ["legacy-connection-b", sellerB.id, "legacy-shop-b", "external/B-002"],
    ["historical-connection", historicalAdmin.id, "historical-shop", "external-history"],
  ]) {
    await pool.query("INSERT INTO marketplace_connections (id,owner_id,shop_id,marketplace,external_shop_id,status,created_at,updated_at) VALUES ($1,$2,$3,'etsy',$4,'pending',$5,$6)", [id, ownerId, shopId, externalShopId, createdAt, updatedAt]);
  }
  await pool.query('UPDATE "user" SET role=$1 WHERE id=$2', ["admin", historicalAdmin.id]);
  await pool.query("INSERT INTO shop_enquiries (id,name,email,stage,message,created_at) VALUES ('11000000-0000-4000-8000-000000000001','Public lead','lead@example.test','starting','I would like help launching my shop.',$1)", [createdAt]);

  async function legacySnapshot() {
    // Cast dates in PostgreSQL to retain all six fractional digits; pg's JS
    // Date parser alone would silently discard microseconds in this proof.
    const queries = {
      listings: "SELECT id,owner_id,title,status,created_at::text,updated_at::text FROM listings ORDER BY id",
      shops: "SELECT id,owner_id,name,created_at::text,updated_at::text FROM shops ORDER BY id",
      orders: "SELECT id,owner_id,shop_id,listing_id,reference,status,created_at::text,updated_at::text FROM orders ORDER BY id",
      connections: "SELECT id,owner_id,shop_id,marketplace,external_shop_id,status,created_at::text,updated_at::text FROM marketplace_connections ORDER BY id",
      enquiries: "SELECT id,name,email,stage,shop_url,message,support_area,created_at::text FROM shop_enquiries ORDER BY id",
    };
    const snapshot: Record<string, unknown[]> = {};
    for (const [name, query] of Object.entries(queries)) snapshot[name] = (await pool.query(query)).rows;
    return snapshot;
  }
  const before = await legacySnapshot();

  await fixture.migrate();
  const migration = await readFile(resolve(`prisma/migrations/${migrationName}/migration.sql`), "utf8");

  await t.test("preserves every legacy column, microsecond timestamp and nullable listing relationship", async () => {
    assert.deepEqual(await legacySnapshot(), before);
    const completed = await pool.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name');
    // Deploy also applies later migrations; verify the complete checked-in
    // history while retaining the PP-002 legacy-data assertions below.
    const expected = (await readdir(resolve("prisma/migrations"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    assert.deepEqual(completed.rows.map((row) => row.migration_name), expected);
    assert.equal((await pool.query("SELECT listing_id FROM orders WHERE id='legacy-unlinked-order'")).rows[0].listing_id, null);
  });

  await t.test("assigns all resources to their original owner's workspace, including a historical admin", async () => {
    const owners = (await pool.query("SELECT owner_id FROM workspaces ORDER BY owner_id")).rows.map((row) => row.owner_id);
    assert.deepEqual(owners, ["empty-legacy-seller", historicalAdmin.id, sellerA.id, sellerB.id].sort());
    for (const table of ["listings", "shops", "orders", "marketplace_connections"]) {
      const invalid = await pool.query(`SELECT r.id FROM ${table} r LEFT JOIN workspaces w ON w.id=r.workspace_id WHERE w.id IS NULL OR w.owner_id<>r.owner_id`);
      assert.deepEqual(invalid.rows, [], `Incorrect workspace ownership in ${table}`);
    }
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM information_schema.columns WHERE table_name='shop_enquiries' AND column_name='workspace_id'")).rows[0].count, 0);
  });

  await t.test("replaying the real migration and Prisma deployment neither duplicates nor moves records", async () => {
    const workspacesBefore = (await pool.query("SELECT id,owner_id,created_at::text,updated_at::text FROM workspaces ORDER BY owner_id")).rows;
    const ownershipBefore = (await pool.query("SELECT id,workspace_id FROM listings UNION ALL SELECT id,workspace_id FROM shops UNION ALL SELECT id,workspace_id FROM orders UNION ALL SELECT id,workspace_id FROM marketplace_connections ORDER BY id")).rows;
    await pool.query(migration);
    await fixture.migrate();
    assert.deepEqual(await legacySnapshot(), before);
    assert.deepEqual((await pool.query("SELECT id,owner_id,created_at::text,updated_at::text FROM workspaces ORDER BY owner_id")).rows, workspacesBefore);
    assert.deepEqual((await pool.query("SELECT id,workspace_id FROM listings UNION ALL SELECT id,workspace_id FROM shops UNION ALL SELECT id,workspace_id FROM orders UNION ALL SELECT id,workspace_id FROM marketplace_connections ORDER BY id")).rows, ownershipBefore);
  });

  const workspaceA = (await pool.query("SELECT id FROM workspaces WHERE owner_id=$1", [sellerA.id])).rows[0].id as string;
  const workspaceB = (await pool.query("SELECT id FROM workspaces WHERE owner_id=$1", [sellerB.id])).rows[0].id as string;

  await t.test("database constraints forbid duplicate personal workspaces, mismatched owners and cross-workspace relationships", async () => {
    await assert.rejects(pool.query("INSERT INTO workspaces (id,owner_id) VALUES ('duplicate-personal',$1)", [sellerA.id]),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23505"));
    await assert.rejects(pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('wrong-workspace',$1,$2,'Invalid')", [sellerA.id, workspaceB]), isForeignKeyError);
    await assert.rejects(pool.query("INSERT INTO orders (id,owner_id,workspace_id,shop_id,reference) VALUES ('wrong-shop',$1,$2,'legacy-shop-b','Invalid')", [sellerA.id, workspaceA]), isForeignKeyError);
    await assert.rejects(pool.query("INSERT INTO orders (id,owner_id,workspace_id,shop_id,listing_id,reference) VALUES ('wrong-listing',$1,$2,'legacy-shop-a','legacy-listing-b','Invalid')", [sellerA.id, workspaceA]), isForeignKeyError);
    await assert.rejects(pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id) VALUES ('wrong-connection-shop',$1,$2,'legacy-shop-b','etsy','invalid-cross-link')", [sellerA.id, workspaceA]), isForeignKeyError);
    await assert.rejects(pool.query("UPDATE orders SET workspace_id=$1 WHERE id='legacy-order-a'", [workspaceB]), isForeignKeyError);
  });

  await t.test("the migrated draft remains visible and a new title-only draft survives a fresh workspace read", async () => {
    const repository = createResourceRepository(prisma);
    const existing = await repository.get(sellerA, "listings", "legacy-draft-a");
    assert.equal(existing.title, "Existing botanical draft");
    assert.equal(existing.status, "draft");
    const draft = await repository.create(sellerA, "listings", { title: "New workspace draft" });
    assert.equal(draft.status, "draft");
    assert.equal((await pool.query("SELECT workspace_id FROM listings WHERE id=$1", [draft.id])).rows[0].workspace_id, workspaceA);
    const refreshed = await createResourceRepository(prisma).list(sellerA, "listings");
    assert.ok(refreshed.some((record) => record.id === existing.id && record.status === "draft"));
    assert.ok(refreshed.some((record) => record.id === draft.id && record.status === "draft"));
    assert.equal("workspaceId" in draft, false);
    assert.equal("ownerId" in draft, false);
    await assert.rejects(repository.get(sellerB, "listings", existing.id), (error) => error instanceof ResourceError && error.status === 404);
    for (const [resource, id] of [
      ["listings", "historical-listing"], ["shops", "historical-shop"],
      ["orders", "historical-order"], ["connections", "historical-connection"],
    ] as const) {
      const denied = (error: unknown) => error instanceof AccessDeniedError && error.status === 403;
      await assert.rejects(repository.list(historicalAdmin, resource), (error) => error instanceof AccessDeniedError && error.status === 403);
      await assert.rejects(repository.get(historicalAdmin, resource, id), denied);
      await assert.rejects(repository.update(historicalAdmin, resource, id, { title: "Unauthorized edit" }), denied);
      await assert.rejects(repository.delete(historicalAdmin, resource, id), denied);
      await assert.rejects(repository.create(historicalAdmin, resource, {}), denied);
    }
  });

  await t.test("two simultaneous first reads provision exactly one personal workspace", async () => {
    const firstRead = { id: "new-seller-first-read", role: "seller", emailVerified: true };
    await prisma.user.create({ data: { ...firstRead, name: "New reader", email: "first-read@example.test" } });
    const [first, second] = await Promise.all([
      createResourceRepository(prisma).list(firstRead, "listings"),
      createResourceRepository(prisma).list(firstRead, "shops"),
    ]);
    assert.deepEqual(first, []);
    assert.deepEqual(second, []);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM workspaces WHERE owner_id=$1", [firstRead.id])).rows[0].count, 1);
  });

  await t.test("two simultaneous first creates provision one workspace and preserve both drafts", async () => {
    const firstUse = { id: "new-seller-first-use", role: "seller", emailVerified: true };
    await prisma.user.create({ data: { ...firstUse, name: "New seller", email: "first-use@example.test" } });
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM workspaces WHERE owner_id=$1", [firstUse.id])).rows[0].count, 0);
    // Independent repository instances mirror separate incoming requests.
    const [first, second] = await Promise.all([
      createResourceRepository(prisma).create(firstUse, "listings", { title: "Concurrent draft one" }),
      createResourceRepository(prisma).create(firstUse, "listings", { title: "Concurrent draft two" }),
    ]);
    assert.notEqual(first.id, second.id);
    const workspaces = (await pool.query("SELECT id FROM workspaces WHERE owner_id=$1", [firstUse.id])).rows;
    assert.equal(workspaces.length, 1);
    const drafts = (await pool.query("SELECT workspace_id FROM listings WHERE owner_id=$1", [firstUse.id])).rows;
    assert.equal(drafts.length, 2);
    assert.ok(drafts.every((row) => row.workspace_id === workspaces[0].id));
  });
});

test("PP-002 aborts a conflicting pre-existing assignment without partially applying schema or backfill", async (t) => {
  const fixture = await createTestDatabase({ migrateThrough: "20261201083545_shop_enquiries" });
  t.after(() => fixture.close());
  await fixture.pool.query('INSERT INTO "user" (id,name,email,role,"emailVerified") VALUES ($1,$1,$2,\'seller\',true)', ["rollback-seller", "rollback@example.test"]);
  await fixture.pool.query("INSERT INTO listings (id,owner_id,title) VALUES ('rollback-draft','rollback-seller','Untouched legacy draft')");
  // Model an inconsistent partial/manual assignment. The migration must fail
  // rather than silently move this row to whichever workspace it creates.
  await fixture.pool.query("ALTER TABLE listings ADD COLUMN workspace_id TEXT");
  await fixture.pool.query("UPDATE listings SET workspace_id='incorrect-workspace' WHERE id='rollback-draft'");
  const before = (await fixture.pool.query("SELECT id,owner_id,title,status,created_at::text,updated_at::text,workspace_id FROM listings")).rows;
  const migration = await readFile(resolve(`prisma/migrations/${migrationName}/migration.sql`), "utf8");
  const client = await fixture.pool.connect();
  try {
    await assert.rejects(client.query(migration), /Personal workspace assignment validation failed/);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  assert.deepEqual((await fixture.pool.query("SELECT id,owner_id,title,status,created_at::text,updated_at::text,workspace_id FROM listings")).rows, before);
  assert.equal((await fixture.pool.query("SELECT to_regclass('public.workspaces') AS relation")).rows[0].relation, null);
  assert.equal((await fixture.pool.query("SELECT count(*)::int AS count FROM information_schema.columns WHERE table_name='shops' AND column_name='workspace_id'")).rows[0].count, 0);

  // Remove only the deliberately inconsistent test assignment and use genuine
  // Prisma deployment to prove the atomic attempt can be retried successfully.
  await fixture.pool.query("ALTER TABLE listings DROP COLUMN workspace_id");
  await fixture.migrate();
  assert.equal((await fixture.pool.query("SELECT count(*)::int AS count FROM listings l JOIN workspaces w ON w.id=l.workspace_id AND w.owner_id=l.owner_id WHERE l.id='rollback-draft'")).rows[0].count, 1);
});
