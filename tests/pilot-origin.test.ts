import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyPublishProvider } from "../lib/etsy/publish-provider";
import { createPrintShrimpOrderProvider } from "../lib/supplier-orders/provider";
import { pilotProviderAuthority, recordPilotOrigin, requirePilotOrigin } from "../lib/pilot-runs/origin";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";

const fingerprint = (value: string) => createHash("sha256").update(value).digest("hex");
const configuration: EtsyConfiguration = { clientId: "fixture-origin-client", sharedSecret: "fixture-origin-secret", encryptionKey: Buffer.alloc(32, 7).toString("base64"), redirectUri: "https://fixture.example.test/api/etsy/callback", deployment: { accessLevel: "commercial", approvalReference: "fixture-only", approvedAt: "2026-12-01", approvedScopes: ["shops_r", "listings_r", "listings_w"], allowedUserIds: [], allowedEtsyUserIds: [] } };

test("PP045 source seals are immutable, scoped and cannot promote fixtures through labels, injected transports or forged authority", { timeout: 120_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const env = process.env as Record<string, string | undefined>, previous = { NODE_ENV: env.NODE_ENV, PILOT_LIVE_EVIDENCE_ENABLED: env.PILOT_LIVE_EVIDENCE_ENABLED };
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete env[key]; else env[key] = value; } });
  env.NODE_ENV = "production"; env.PILOT_LIVE_EVIDENCE_ENABLED = "true";
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Origin fixture merchant", email: `origin-${randomUUID()}@example.test`, emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), shops = createShopRepository(database.prisma), shop = await shops.create(actor, workspace.id, { name: "CosyHousePrints" }), otherShop = await shops.create(actor, workspace.id, { name: "Independent shop" });
  const context = { shopId: shop.id, shopName: "CosyHousePrints", externalShopId: "10101", externalShopName: "CosyHousePrints", connectionId: randomUUID(), generation: 1 };
  let calls = 0;
  const transport: typeof fetch = async () => { calls++; throw new Error("No provider requests are permitted in origin tests."); };
  const injected = createEtsyPublishProvider(configuration, { fetch: transport }).session("fixture-origin-token", context);
  const input = { workspaceId: workspace.id, shopId: shop.id, subjectKind: "etsy_publication" as const, subjectId: randomUUID(), fingerprint: fingerprint("exact-approved-fixture-revision"), source: "etsy_api", externalShopId: "10101", externalReference: "60001", at: new Date("2026-12-03T12:00:00Z") };
  const fixture = await database.prisma.$transaction((tx) => recordPilotOrigin(tx, input, pilotProviderAuthority(injected, "etsy")));
  assert.equal(fixture?.origin, "rehearsal");
  assert.equal((await database.prisma.$transaction((tx) => requirePilotOrigin(tx, input, "rehearsal"))).valid, true);
  assert.equal((await database.prisma.$transaction((tx) => requirePilotOrigin(tx, input, "live"))).valid, false);

  // A genuinely default server factory is gated separately. Merely retrying an
  // existing fixture under it never relabels the original immutable observation.
  const production = createEtsyPublishProvider(configuration).session("fixture-origin-token", context);
  assert.equal((await database.prisma.$transaction((tx) => recordPilotOrigin(tx, input, pilotProviderAuthority(production, "etsy"))))?.origin, "rehearsal");
  const forged = { ...input, subjectId: randomUUID(), fingerprint: fingerprint("forged-capability") };
  assert.equal((await database.prisma.$transaction((tx) => recordPilotOrigin(tx, forged, { origin: "live", provider: "etsy" })))?.origin, "rehearsal");
  const wrongShop = { ...input, subjectId: randomUUID(), fingerprint: fingerprint("wrong-provider-shop"), externalShopId: "20202" };
  assert.equal((await database.prisma.$transaction((tx) => recordPilotOrigin(tx, wrongShop, pilotProviderAuthority(production, "etsy"))))?.origin, "rehearsal");
  env.PILOT_LIVE_EVIDENCE_ENABLED = "false";
  const disabled = createEtsyPublishProvider(configuration).session("fixture-origin-token", context), disabledInput = { ...input, subjectId: randomUUID(), fingerprint: fingerprint("gate-disabled") };
  assert.equal((await database.prisma.$transaction((tx) => recordPilotOrigin(tx, disabledInput, pilotProviderAuthority(disabled, "etsy"))))?.origin, "rehearsal");
  assert.equal(pilotProviderAuthority({}, "etsy"), undefined);
  const supplier = createPrintShrimpOrderProvider({ fetch: transport }).session("psk_live_" + "R".repeat(32));
  assert.equal(pilotProviderAuthority(supplier, "etsy"), undefined);
  const supplierInput = { ...input, subjectKind: "supplier_submission" as const, subjectId: randomUUID(), fingerprint: fingerprint("fixture-supplier"), source: "printshrimp_api", externalShopId: undefined, externalReference: randomUUID() };
  assert.equal((await database.prisma.$transaction((tx) => recordPilotOrigin(tx, supplierInput, pilotProviderAuthority(supplier, "printshrimp"))))?.origin, "rehearsal");

  assert.equal((await database.prisma.$transaction((tx) => requirePilotOrigin(tx, { ...input, shopId: otherShop.id }, "rehearsal"))).valid, false);
  assert.equal((await database.prisma.$transaction((tx) => requirePilotOrigin(tx, { ...input, workspaceId: randomUUID() }, "rehearsal"))).valid, false);
  assert.equal((await database.prisma.$transaction((tx) => requirePilotOrigin(tx, { ...input, externalReference: "60002" }, "rehearsal"))).valid, false);
  await assert.rejects(database.prisma.pilotEvidenceOrigin.update({ where: { id: fixture!.id }, data: { origin: "live" } }));
  await assert.rejects(database.prisma.pilotEvidenceOrigin.delete({ where: { id: fixture!.id } }));
  await assert.rejects(database.prisma.$transaction((tx) => recordPilotOrigin(tx, { ...input, source: "https://private.example.test?token=fixture-secret" })));
  await assert.rejects(database.prisma.$transaction((tx) => recordPilotOrigin(tx, { ...input, externalReference: "Buyer name and address" })));
  const captured = JSON.stringify(await database.prisma.pilotEvidenceOrigin.findMany());
  for (const secret of ["fixture-origin-token", "fixture-origin-secret", "Buyer name and address", "fixture-secret", "psk_live_"]) assert.ok(!captured.includes(secret));
  assert.equal(calls, 0, "Creating origin fixtures makes no live or fixture provider request.");
});
