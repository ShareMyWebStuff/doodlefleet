import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "../generated/prisma/client";
import { assertListingProductActiveForNewWork, retiredProductListingIdsInTransaction } from "../lib/products/lifecycle";

function lifecycleFixture() {
  const editors = [{ listingId: "relinked", productId: "active" }, { listingId: "unlinked", productId: null }];
  const links = ["relinked", "unlinked", "legacy"].map((listingId) => ({ listingId, productId: "retired" }));
  const states = [{ id: "active", status: "active", retiredAt: null }, { id: "retired", status: "archived", retiredAt: new Date("2026-12-04T10:00:00Z") }];
  let legacyReads = 0;
  const tx = {
    async $queryRaw(query: unknown, ...values: unknown[]) {
      if (Array.isArray(query)) {
        if (query.join("").includes("information_schema")) return [{ present: true }];
        return states.filter((state) => state.id === values[0]);
      }
      return states;
    },
    listingEditorState: {
      async findFirst({ where }: { where: { listingId: string } }) { return editors.find((row) => row.listingId === where.listingId) ?? null; },
      async findMany() { return editors; },
    },
    productListingLink: {
      async findMany({ where }: { where: { listingId: string | { in: string[] } } }) {
        legacyReads++;
        return typeof where.listingId === "string" ? links.filter((row) => row.listingId === where.listingId) : links;
      },
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, legacyReads: () => legacyReads };
}

test("a current active product or explicit unlink takes precedence over retired historical catalogue links", async () => {
  const fixture = lifecycleFixture();
  await assertListingProductActiveForNewWork(fixture.tx, "workspace", "relinked");
  await assertListingProductActiveForNewWork(fixture.tx, "workspace", "unlinked");
  assert.equal(fixture.legacyReads(), 0);
  await assert.rejects(assertListingProductActiveForNewWork(fixture.tx, "workspace", "legacy"), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
});

test("new-work UI choices apply the same current-product precedence while retaining legacy retirement protection", async () => {
  const fixture = lifecycleFixture();
  assert.deepEqual([...await retiredProductListingIdsInTransaction(fixture.tx, "workspace", ["relinked", "unlinked", "legacy"])], ["legacy"]);
});
