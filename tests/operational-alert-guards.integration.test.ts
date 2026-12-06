import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { createOperationalAlertService } from "../lib/operational-alerts/service";
import type { Prisma } from "../generated/prisma/client";
import { createTestDatabase } from "./helpers/database";
import { operationalAlertFixtures } from "./helpers/operational-alerts-fixtures";

test("PP044 retained occurrences and durable delivery intents resist replay and abandoned attempts", { timeout: 240_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const fixture = await operationalAlertFixtures(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex"));
  const { owner, operator, workspace } = fixture;
  let sends = 0;
  const service = createOperationalAlertService({ database: database.prisma, now: fixture.now, notificationAdapter: { async send() { sends++; return { outcome: "sent" }; } } });
  await t.test("replaying a preference request cannot restore an older selection after a newer change", async () => {
    const requestKey = randomUUID();
    await service.savePreferences(operator, workspace.id, { emailTypes: ["render_failed"], requestKey });
    await service.savePreferences(operator, workspace.id, { emailTypes: [], requestKey: randomUUID() });
    await service.savePreferences(operator, workspace.id, { emailTypes: ["render_failed"], requestKey });
    assert.deepEqual((await service.preferences(operator, workspace.id)).emailTypes, []);
    await assert.rejects(service.savePreferences(operator, workspace.id, { emailTypes: [], requestKey }), (error) => error instanceof Error && "status" in error && error.status === 409);
  });
  let alertId = "", deliveryId = "";
  await t.test("a lost worker after the committed send intent becomes unknown and is never resent", async () => {
    const render = await fixture.failRender();
    await service.savePreferences(operator, workspace.id, { emailTypes: ["render_failed"] });
    const alert = (await service.list(operator, workspace.id)).records.find((row) => row.source.subjectId === render.items[0].id); assert.ok(alert); alertId = alert.id;
    const pending = await database.prisma.operationalAlertDelivery.findFirstOrThrow({ where: { alertId, recipientId: operator.id } }); deliveryId = pending.id;
    // Simulate only a crash checkpoint, not a provider success. The worker has
    // to retain uncertainty even if it cannot know whether an email was sent.
    await database.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('peppypress.alert_workspace',${workspace.id},true),set_config('peppypress.alert_worker','on',true)`;
      await tx.operationalAlertDelivery.update({ where: { id: deliveryId }, data: { status: "sending", attempts: 1, leaseId: randomUUID(), leaseExpiresAt: new Date(fixture.now().getTime() - 1000), lastAttemptAt: fixture.now() } });
    });
    assert.equal((await service.processNotifications()).unknown, 1);
    await service.processNotifications(); assert.equal(sends, 0);
    assert.equal((await database.prisma.operationalAlertDelivery.findUniqueOrThrow({ where: { id: deliveryId } })).status, "unknown");
  });
  await t.test("database uniqueness and immutable terminal delivery evidence prevent duplicate effects", async () => {
    await assert.rejects(database.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('peppypress.alert_workspace',${workspace.id},true),set_config('peppypress.alert_worker','on',true)`;
      await tx.operationalAlertDelivery.create({ data: { workspaceId: workspace.id, alertId, recipientId: operator.id } });
    }));
    await assert.rejects(database.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('peppypress.alert_workspace',${workspace.id},true),set_config('peppypress.alert_worker','on',true)`;
      await tx.operationalAlertDelivery.update({ where: { id: deliveryId }, data: { status: "queued", attempts: 0 } });
    }));
    await assert.rejects(database.prisma.operationalAlertDelivery.delete({ where: { id: deliveryId } }));
    const alert = await database.prisma.operationalAlert.findUniqueOrThrow({ where: { id: alertId } });
    await assert.rejects(database.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('peppypress.alert_workspace',${workspace.id},true),set_config('peppypress.alert_worker','on',true)`;
      await tx.operationalAlert.create({ data: { workspaceId: workspace.id, sourceKey: alert.sourceKey, type: alert.type, subjectType: alert.subjectType, subjectId: alert.subjectId, source: alert.source as Prisma.InputJsonValue } });
    }));
    assert.equal(await database.prisma.operationalAlertDelivery.count({ where: { alertId, recipientId: operator.id } }), 1);
  });
  await t.test("resolved history retains its prior attempt metadata after a missed recovery and fresh failure", async () => {
    const expiresAt = new Date(fixture.now().getTime() - 1000);
    await database.prisma.etsyShopConnection.update({ where: { shopId: fixture.shopA.id }, data: { operationId: randomUUID(), operationExpiresAt: expiresAt, lastCheckAt: fixture.now() } });
    const original = (await service.list(owner, workspace.id)).records.find((row) => row.source.subjectType === "etsy_connection"); assert.ok(original);
    const originalCheck = original.source.lastAttemptAt?.toISOString(), originalEpoch = original.source.sourceKey;
    // The connection's successful-check epoch is source evidence. Simulate a
    // recovered check and later abandoned check between alert-worker polls.
    fixture.advance(5000);
    await database.prisma.etsyShopConnection.update({ where: { shopId: fixture.shopA.id }, data: { lastSuccessfulCheck: fixture.now(), operationId: null, operationExpiresAt: null } });
    fixture.advance(5000);
    await database.prisma.etsyShopConnection.update({ where: { shopId: fixture.shopA.id }, data: { operationId: randomUUID(), operationExpiresAt: expiresAt, lastCheckAt: fixture.now() } });
    const current = (await service.list(owner, workspace.id)).records.find((row) => row.source.subjectType === "etsy_connection"); assert.ok(current); assert.notEqual(current.id, original.id); assert.notEqual(current.source.sourceKey, originalEpoch);
    const retained = (await service.detail(owner, workspace.id, original.id)).alert;
    assert.equal(retained.status, "resolved"); assert.equal(retained.source.sourceKey, originalEpoch); assert.equal(retained.source.lastAttemptAt?.toISOString(), originalCheck);
    assert.equal(retained.actionLabel, "Open current source record"); assert.equal(retained.currentSourceHref, current.currentSourceHref);
  });
});
