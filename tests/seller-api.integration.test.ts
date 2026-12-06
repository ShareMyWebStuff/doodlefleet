import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
import { after, before, describe, it } from "node:test";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import type { ResourceName } from "../lib/data/resources";
import { createTestDatabase, type TestDatabase } from "./helpers/database";

// Match Next's server compiler alias when loading actual route handlers in Node.
register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const collection = await import("../app/api/seller/[resource]/route");
const detail = await import("../app/api/seller/[resource]/[id]/route");

const baseURL = "http://localhost:3000";
const resources: ResourceName[] = ["listings", "shops", "orders", "connections"];
type ApiRecord = { id: string; createdAt: string; updatedAt: string; [field: string]: unknown };
type Identity = { id: string; cookie: string };

describe("Seller APIs resolve personal workspaces from authenticated sessions", { concurrency: false }, () => {
  let database: TestDatabase;
  let sellerA: Identity;
  let sellerB: Identity;
  let admin: Identity;
  let workspaceA: string;
  let workspaceB: string;
  const recordsA = {} as Record<ResourceName, ApiRecord>;
  const recordsB = {} as Record<ResourceName, ApiRecord>;
  let unlinkedOrder: ApiRecord;
  const savedEnvironment = Object.fromEntries(
    ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]),
  );

  before(async () => {
    database = await createTestDatabase();
    const secret = randomBytes(48).toString("hex");
    Object.assign(process.env, {
      DATABASE_URL: database.connectionString,
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: baseURL,
      AUTH_TRUST_RAILWAY_PROXY: "false",
    });
    const emails: AuthEmail[] = [];
    const auth = createDoodleFleetAuth({
      database: database.prisma,
      baseURL,
      secret,
      sendEmail: async (message) => { emails.push(message); },
    });

    async function verifiedIdentity(name: string): Promise<Identity> {
      const email = `${name}@example.test`;
      const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { origin: baseURL, "content-type": "application/json" },
        body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL: "/dashboard" }),
      }));
      assert.equal(response.status, 200);
      const { user } = await response.json();
      const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
      assert.ok(link, "Expected an in-memory verification email, never an external send.");
      const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } }));
      assert.equal(verified.status, 302);
      const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
      assert.ok(cookie.includes("session_token="));
      return { id: user.id, cookie };
    }

    sellerA = await verifiedIdentity("workspace-api-seller-a");
    sellerB = await verifiedIdentity("workspace-api-seller-b");
    admin = await verifiedIdentity("workspace-api-admin");
    await database.pool.query('UPDATE "user" SET role=$1 WHERE id=$2', ["admin", admin.id]);
  });

  after(async () => {
    // The route composition root has its own pool; close it before its disposable database.
    if (database) await getDatabase().$disconnect();
    await database?.close();
    for (const [key, value] of Object.entries(savedEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function request(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    resource: ResourceName,
    identity?: Identity,
    id?: string,
    input?: Record<string, unknown>,
    origin = baseURL,
  ) {
    const route = `${baseURL}/api/seller/${resource}${id ? `/${id}` : ""}`;
    const message = new Request(route, {
      method,
      headers: {
        origin,
        ...(identity ? { cookie: identity.cookie } : {}),
        ...(input ? { "content-type": "application/json" } : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
    const response = id
      ? await detail[method as "GET" | "PATCH" | "DELETE"](message, { params: Promise.resolve({ resource, id }) })
      : await collection[method as "GET" | "POST"](message, { params: Promise.resolve({ resource }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }

  async function create(resource: ResourceName, input: Record<string, unknown>, identity: Identity) {
    const response = await request("POST", resource, identity, undefined, input);
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.deepEqual(Object.keys(body), ["record"]);
    return body.record as ApiRecord;
  }

  it("provisions exactly one personal workspace during simultaneous first API requests", async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, () => request("GET", "listings", sellerA)));
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { records: [] });
    }
    assert.equal((await request("GET", "listings", sellerB)).status, 200);
    const workspaces = (await database.pool.query('SELECT id, owner_id FROM workspaces ORDER BY owner_id')).rows;
    assert.equal(workspaces.filter((workspace) => workspace.owner_id === sellerA.id).length, 1);
    assert.equal(workspaces.filter((workspace) => workspace.owner_id === sellerB.id).length, 1);
    workspaceA = workspaces.find((workspace) => workspace.owner_id === sellerA.id).id;
    workspaceB = workspaces.find((workspace) => workspace.owner_id === sellerB.id).id;
    assert.notEqual(workspaceA, workspaceB);
  });

  it("keeps creation and JSON contracts while ignoring forged ownership and workspace IDs", async () => {
    for (const [identity, records, name] of [[sellerA, recordsA, "A"], [sellerB, recordsB, "B"]] as const) {
      records.listings = await create("listings", {
        title: `Seller ${name} draft`,
        ownerId: identity === sellerA ? sellerB.id : sellerA.id,
        workspaceId: identity === sellerA ? workspaceB : workspaceA,
        workspace_id: identity === sellerA ? workspaceB : workspaceA,
      }, identity);
      records.shops = await create("shops", { name: `Seller ${name} shop` }, identity);
      records.orders = await create("orders", { shopId: records.shops.id, listingId: records.listings.id, reference: `Order ${name}` }, identity);
      records.connections = await create("connections", { shopId: records.shops.id, marketplace: "etsy", externalShopId: `etsy-${name}` }, identity);
    }
    const expectedFields: Record<ResourceName, string[]> = {
      listings: ["id", "title", "status", "createdAt", "updatedAt"],
      shops: ["id", "name", "createdAt", "updatedAt"],
      orders: ["id", "shopId", "listingId", "reference", "status", "createdAt", "updatedAt"],
      connections: ["id", "shopId", "marketplace", "externalShopId", "status", "createdAt", "updatedAt"],
    };
    for (const resource of resources) {
      assert.deepEqual(Object.keys(recordsA[resource]).sort(), expectedFields[resource].sort());
      assert.ok(Number.isFinite(Date.parse(recordsA[resource].createdAt)));
      assert.ok(Number.isFinite(Date.parse(recordsA[resource].updatedAt)));
      const response = await request("GET", resource, sellerA, recordsA[resource].id);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { record: recordsA[resource] });
    }
    assert.equal(recordsA.listings.status, "draft");
    const draft = (await database.pool.query('SELECT owner_id, workspace_id FROM listings WHERE id=$1', [recordsA.listings.id])).rows[0];
    assert.deepEqual(draft, { owner_id: sellerA.id, workspace_id: workspaceA });
  });

  it("isolates every resource for list, read, edit and delete through the real routes", async () => {
    const patches: Record<ResourceName, Record<string, unknown>> = {
      listings: { title: "Updated private draft" },
      shops: { name: "Updated private shop" },
      orders: { reference: "Updated private order" },
      connections: { externalShopId: "Updated-private-etsy" },
    };
    for (const resource of resources) {
      const list = await request("GET", resource, sellerA);
      assert.equal(list.status, 200);
      assert.deepEqual((await list.json()).records.map((record: ApiRecord) => record.id), [recordsA[resource].id]);
      assert.equal((await request("GET", resource, sellerA, recordsB[resource].id)).status, 404);
      assert.equal((await request("PATCH", resource, sellerA, recordsB[resource].id, patches[resource])).status, 404);
      assert.equal((await request("DELETE", resource, sellerA, recordsB[resource].id)).status, 404);
      const updated = await request("PATCH", resource, sellerA, recordsA[resource].id, {
        ...patches[resource], owner_id: sellerB.id, workspaceId: workspaceB,
      });
      assert.equal(updated.status, 200);
      const { record } = await updated.json();
      for (const [field, value] of Object.entries(patches[resource])) assert.equal(record[field], value);
      assert.equal(record.id, recordsA[resource].id);
      assert.equal("ownerId" in record || "workspaceId" in record, false);
      assert.equal((await request("GET", resource, sellerB, recordsB[resource].id)).status, 200);
    }
    const unchangedOwner = (await database.pool.query('SELECT owner_id, workspace_id FROM listings WHERE id=$1', [recordsA.listings.id])).rows[0];
    assert.deepEqual(unchangedOwner, { owner_id: sellerA.id, workspace_id: workspaceA });
  });

  it("rejects cross-workspace links on create and update and retains optional order listings", async () => {
    const attempts: [ResourceName, Record<string, unknown>][] = [
      ["orders", { shopId: recordsB.shops.id, reference: "Wrong shop" }],
      ["orders", { shopId: recordsA.shops.id, listingId: recordsB.listings.id, reference: "Wrong listing" }],
      ["connections", { shopId: recordsB.shops.id, marketplace: "etsy", externalShopId: "wrong-shop" }],
    ];
    for (const [resource, input] of attempts) {
      assert.equal((await request("POST", resource, sellerA, undefined, input)).status, 404);
    }
    for (const [resource, input] of [
      ["orders", { shopId: recordsB.shops.id }],
      ["orders", { listingId: recordsB.listings.id }],
      ["connections", { shopId: recordsB.shops.id }],
    ] as const) {
      assert.equal((await request("PATCH", resource, sellerA, recordsA[resource].id, input)).status, 404);
    }
    unlinkedOrder = await create("orders", { shopId: recordsA.shops.id, listingId: null, reference: "No linked listing" }, sellerA);
    assert.equal(unlinkedOrder.listingId, null);
    const cleared = await request("PATCH", "orders", sellerA, recordsA.orders.id, { listingId: null });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).record.listingId, null);
    const refreshed = await request("GET", "orders", sellerA, recordsA.orders.id);
    assert.equal((await refreshed.json()).record.listingId, null);
  });

  it("preserves anonymous, platform admin and same-origin access rules", async () => {
    for (const resource of resources) {
      for (const [identity, expected] of [[undefined, 401], [admin, 403]] as const) {
        assert.equal((await request("GET", resource, identity)).status, expected);
        assert.equal((await request("GET", resource, identity, recordsA[resource].id)).status, expected);
        assert.equal((await request("POST", resource, identity, undefined, { title: "Denied" })).status, expected);
        assert.equal((await request("PATCH", resource, identity, recordsA[resource].id, { title: "Denied" })).status, expected);
        assert.equal((await request("DELETE", resource, identity, recordsA[resource].id)).status, expected);
      }
    }
    assert.equal((await request("POST", "listings", sellerA, undefined, { title: "Cross-origin" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await request("PATCH", "listings", sellerA, recordsA.listings.id, { title: "Cross-origin" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await request("DELETE", "listings", sellerA, recordsA.listings.id, undefined, "https://untrusted.example.test")).status, 403);
    assert.equal((await database.pool.query('SELECT count(*)::int AS count FROM workspaces WHERE owner_id=$1', [admin.id])).rows[0].count, 0);
  });

  it("deletes only the seller's own records with unchanged 204 responses", async () => {
    assert.equal((await request("DELETE", "orders", sellerA, unlinkedOrder.id)).status, 204);
    for (const resource of ["connections", "orders", "listings", "shops"] as const) {
      const response = await request("DELETE", resource, sellerA, recordsA[resource].id);
      assert.equal(response.status, 204);
      assert.equal(await response.text(), "");
      assert.equal((await request("GET", resource, sellerA, recordsA[resource].id)).status, 404);
      assert.equal((await request("GET", resource, sellerB, recordsB[resource].id)).status, 200);
    }
  });
});
