import assert from "node:assert/strict";
import test from "node:test";

import { AccessDeniedError } from "../lib/auth/access-policy";
import { createResourceRepository, ResourceError, type ResourceName } from "../lib/data/resources";
import { createTestDatabase } from "./helpers/database";

const sellerA = { id: "seller-a", role: "seller", emailVerified: true };
const sellerB = { id: "seller-b", role: "seller", emailVerified: true };
const platformAdmin = { id: "platform-admin", role: "admin", emailVerified: true };
const notFound = (error: unknown) => error instanceof ResourceError && error.status === 404;

test("Prisma resources enforce ownership independently of role and submitted IDs", async (t) => {
  const fixture = await createTestDatabase();
  t.after(() => fixture.close());
  const repository = createResourceRepository(fixture.prisma);
  for (const actor of [sellerA, sellerB, platformAdmin]) {
    await fixture.prisma.user.create({ data: {
      id: actor.id, name: actor.id, email: `${actor.id}@example.test`, emailVerified: true, role: actor.role,
    } });
  }

  await t.test("PP-001 title-only listing persists as a private seller draft after a fresh list read", async () => {
    const title = "Personalised botanical art print";
    const draft = await repository.create(sellerA, "listings", { title });
    try {
      assert.equal(draft.status, "draft");
      assert.deepEqual(await fixture.prisma.listing.findUniqueOrThrow({
        where: { id: draft.id }, select: { title: true, status: true, ownerId: true },
      }), { title, status: "draft", ownerId: sellerA.id });

      // A new repository read represents returning to the dashboard rather
      // than keeping the creation response in client memory.
      const reloadedRepository = createResourceRepository(fixture.prisma);
      const reloaded = await reloadedRepository.list(sellerA, "listings");
      assert.deepEqual(reloaded.map(({ id, title, status }) => ({ id, title, status })), [
        { id: draft.id, title, status: "draft" },
      ]);
      assert.deepEqual(await reloadedRepository.list(sellerB, "listings"), []);
      await assert.rejects(reloadedRepository.get(sellerB, "listings", draft.id), notFound);
      const denied = (error: unknown) => error instanceof AccessDeniedError && error.status === 403;
      await assert.rejects(reloadedRepository.list(platformAdmin, "listings"), denied);
      await assert.rejects(reloadedRepository.get(platformAdmin, "listings", draft.id), denied);
    } finally {
      await repository.delete(sellerA, "listings", draft.id);
    }
  });

  const shopA = await repository.create(sellerA, "shops", { name: "Shop A" });
  const shopB = await repository.create(sellerB, "shops", { name: "Shop B" });
  const listingA = await repository.create(sellerA, "listings", { title: "Listing A" });
  const listingB = await repository.create(sellerB, "listings", { title: "Listing B" });
  const orderA = await repository.create(sellerA, "orders", { shopId: shopA.id, listingId: listingA.id, reference: "Order A" });
  const orderB = await repository.create(sellerB, "orders", { shopId: shopB.id, listingId: listingB.id, reference: "Order B" });
  const connectionA = await repository.create(sellerA, "connections", { shopId: shopA.id, marketplace: "etsy", externalShopId: "etsy-a" });
  const connectionB = await repository.create(sellerB, "connections", { shopId: shopB.id, marketplace: "etsy", externalShopId: "etsy-b" });

  const records: [ResourceName, string, string, Record<string, string>][] = [
    ["shops", shopA.id, shopB.id, { name: "Updated A" }],
    ["listings", listingA.id, listingB.id, { title: "Updated A" }],
    ["orders", orderA.id, orderB.id, { reference: "Updated A" }],
    ["connections", connectionA.id, connectionB.id, { externalShopId: "updated-etsy-a" }],
  ];

  await t.test("each resource supports owned reads and updates but denies another seller's reads, updates and deletes", async () => {
    for (const [resource, ownId, otherId, patch] of records) {
      const own = await repository.list(sellerA, resource);
      assert.deepEqual(own.map((record) => record.id), [ownId]);
      assert.equal((await repository.get(sellerA, resource, ownId)).id, ownId);
      assert.equal("ownerId" in own[0], false);
      assert.equal("workspaceId" in own[0], false);
      assert.equal((await repository.update(sellerA, resource, ownId, patch)).id, ownId);
      await assert.rejects(repository.get(sellerA, resource, otherId), notFound);
      await assert.rejects(repository.update(sellerA, resource, otherId, patch), notFound);
      await assert.rejects(repository.delete(sellerA, resource, otherId), notFound);
      await assert.rejects(repository.get(sellerA, resource, "missing-id"), notFound);
      assert.equal((await repository.get(sellerB, resource, otherId)).id, otherId);
    }
  });

  await t.test("platform admin gets no implicit seller record access", async () => {
    for (const [resource, ownId, , patch] of records) {
      const denied = (error: unknown) => error instanceof AccessDeniedError && error.status === 403;
      await assert.rejects(repository.list(platformAdmin, resource), denied);
      await assert.rejects(repository.get(platformAdmin, resource, ownId), denied);
      await assert.rejects(repository.update(platformAdmin, resource, ownId, patch), denied);
      await assert.rejects(repository.delete(platformAdmin, resource, ownId), denied);
      await assert.rejects(repository.create(platformAdmin, resource, patch), denied);
    }
  });

  await t.test("client owner and role fields cannot reassign or create another seller's records", async () => {
    const forged = await repository.create(sellerA, "listings", {
      title: "Still owned by A", ownerId: sellerB.id, owner_id: sellerB.id, role: "admin", id: "chosen-client-id",
      workspaceId: (await fixture.prisma.workspace.findUniqueOrThrow({ where: { ownerId: sellerB.id } })).id,
      workspace_id: "client-supplied-workspace",
    });
    assert.notEqual(forged.id, "chosen-client-id");
    const created = await fixture.prisma.listing.findUniqueOrThrow({ where: { id: forged.id }, select: { ownerId: true, workspaceId: true } });
    assert.equal(created.ownerId, sellerA.id);
    assert.equal(created.workspaceId, (await fixture.prisma.workspace.findUniqueOrThrow({ where: { ownerId: sellerA.id } })).id);
    await repository.update(sellerA, "listings", forged.id, { title: "Still A", ownerId: sellerB.id, workspaceId: "client-supplied-workspace" });
    assert.equal((await fixture.prisma.listing.findUniqueOrThrow({ where: { id: forged.id } })).workspaceId, created.workspaceId);
    await assert.rejects(repository.get(sellerB, "listings", forged.id), notFound);
    await repository.delete(sellerA, "listings", forged.id);
    await assert.rejects(repository.get(sellerA, "listings", forged.id), notFound);
  });

  await t.test("relationships require ownership and database foreign keys prevent bypass", async () => {
    await assert.rejects(repository.create(sellerA, "orders", { shopId: shopB.id, reference: "Forbidden shop" }), notFound);
    await assert.rejects(repository.create(sellerA, "orders", { shopId: shopA.id, listingId: listingB.id, reference: "Forbidden listing" }), notFound);
    await assert.rejects(repository.update(sellerA, "orders", orderA.id, { shopId: shopB.id }), notFound);
    await assert.rejects(repository.create(sellerA, "connections", { shopId: shopB.id, marketplace: "etsy", externalShopId: "other-shop" }), notFound);
    await assert.rejects(repository.update(sellerA, "connections", connectionA.id, { shopId: shopB.id }), notFound);
    await assert.rejects(
      fixture.pool.query("INSERT INTO orders (id, owner_id, workspace_id, shop_id, reference) VALUES ('bypassed', $1, $2, $3, 'Forbidden')", [sellerA.id, (await fixture.prisma.workspace.findUniqueOrThrow({ where: { ownerId: sellerA.id } })).id, shopB.id]),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23503"),
    );
  });

  await t.test("Prisma constraint failures are returned as safe conflicts without database details", async () => {
    const conflict = (error: unknown) => error instanceof ResourceError && error.status === 409;
    await assert.rejects(repository.delete(sellerA, "shops", shopA.id), conflict);
    await assert.rejects(repository.create(sellerA, "connections", {
      shopId: shopA.id, marketplace: "etsy", externalShopId: "updated-etsy-a",
    }), conflict);
    assert.equal((await repository.get(sellerA, "shops", shopA.id)).id, shopA.id);
  });

  await t.test("marketplace metadata cannot grant authorization or expose credentials", async () => {
    const connection = await repository.get(sellerA, "connections", connectionA.id);
    assert.equal(connection.status, "pending");
    assert.equal("accessToken" in connection, false);
    assert.equal("refreshToken" in connection, false);
    for (const patch of [{ status: "authorized" }, { accessToken: "secret" }, { refreshToken: "secret" }]) {
      await assert.rejects(repository.update(sellerA, "connections", connectionA.id, patch), (error) => error instanceof ResourceError && error.status === 400);
    }
    // An unverified external ID is not a global shop-ownership claim.
    const pending = await repository.create(sellerB, "connections", { shopId: shopB.id, marketplace: "etsy", externalShopId: "updated-etsy-a" });
    assert.equal(pending.status, "pending");
    await repository.delete(sellerB, "connections", pending.id);
  });

  await t.test("owned deletes work in relationship order without deleting another seller's data", async () => {
    await repository.delete(sellerA, "connections", connectionA.id);
    await repository.delete(sellerA, "orders", orderA.id);
    await repository.delete(sellerA, "listings", listingA.id);
    await repository.delete(sellerA, "shops", shopA.id);
    for (const [resource, ownId, otherId] of records) {
      await assert.rejects(repository.get(sellerA, resource, ownId), notFound);
      assert.equal((await repository.get(sellerB, resource, otherId)).id, otherId);
    }
  });
});
