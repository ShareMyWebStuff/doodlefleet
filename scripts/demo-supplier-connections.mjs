import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const fixturePassword = "DoodleFleetDemo123!";
const fixtureKey = "psk_live_" + "F".repeat(32);

async function reservePort(requested) {
  const server = createServer();
  await new Promise((done, fail) => { server.once("error", fail); server.listen(requested ?? 0, "127.0.0.1", done); });
  const value = server.address().port;
  await new Promise((done, fail) => server.close((error) => error ? fail(error) : done()));
  return value;
}
async function waitForServer(child, baseURL) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error("The disposable server exited before startup.");
    try { if ((await fetch(baseURL + "/sign-in")).ok) return; } catch { /* Still starting. */ }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("The disposable server did not start.");
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  async function wait() {
    let timer;
    try { await Promise.race([exited, new Promise((done) => { timer = setTimeout(done, 5000); })]); }
    finally { clearTimeout(timer); }
  }
  child.kill(); await wait();
  if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await wait(); }
  if (child.exitCode === null && child.signalCode === null) throw new Error("The disposable server could not be stopped safely.");
}

export async function main(args = process.argv.slice(2)) {
  let requestedPort, smoke = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--smoke") { smoke = true; continue; }
    if (args[index] === "--port" && /^\d+$/u.test(args[index + 1] ?? "")) { requestedPort = Number(args[++index]); continue; }
    console.error("Usage: npm run demo:supplier-connections -- [--port 3100] [--smoke]"); process.exitCode = 1; return;
  }
  if (requestedPort !== undefined && (!Number.isSafeInteger(requestedPort) || requestedPort < 1024 || requestedPort > 65535)) {
    console.error("Choose a local demo port between 1024 and 65535."); process.exitCode = 1; return;
  }
  const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
  if (resolve(process.cwd()) !== root) { console.error("Run the supplier demo from the DoodleFleet repository root."); process.exitCode = 1; return; }
  try { await access(join(root, ".next", "BUILD_ID")); }
  catch { console.error("Run npm run build before starting this disposable supplier demo."); process.exitCode = 1; return; }

  let database, child, directory, consoleInput; let stopping = false, runtimeLog = "";
  let stop;
  const stopped = new Promise((done) => { stop = () => { stopping = true; consoleInput?.close(); done(); }; });
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createTestDatabase }, { createDoodleFleetAuth }, { resolvePersonalWorkspace }, { createShopRepository }, { createShopSetupService }, { emptyShopSetupContent }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../lib/auth/config.ts"), import("../lib/data/workspaces.ts"), import("../lib/workspaces/shops.ts"),
      import("../lib/workspaces/shop-setup.ts"), import("../lib/workspaces/shop-setup-policy.ts"),
    ]);
    console.log("Preparing a disposable local supplier fixture. No existing database is used.");
    database = await createTestDatabase();
    if (stopping) return;
    const appPort = await reservePort(requestedPort), baseURL = "http://127.0.0.1:" + appPort, authSecret = randomBytes(36).toString("base64url"), encryptionKey = randomBytes(32).toString("base64");
    const emails = [];
    const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret: authSecret, trustRailwayProxy: true, sendEmail: async (message) => { emails.push(message); } });
    async function person(name, email, ip) {
      const headers = { origin: baseURL, "content-type": "application/json", "x-real-ip": ip };
      const created = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers, body: JSON.stringify({ name, email, password: fixturePassword, callbackURL: "/dashboard" }) }));
      assert.equal(created.status, 200); const { user } = await created.json();
      const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link);
      assert.equal((await auth.handler(new Request(link, { headers }))).status, 302);
      emails.length = 0;
      return { ...user, email, role: "seller", emailVerified: true };
    }
    const owner = await person("Demo Merchant", "supplier-demo-owner@example.test", "192.0.2.31"), fallback = await person("Demo Fallback", "supplier-demo-fallback@example.test", "192.0.2.32");
    const workspace = await resolvePersonalWorkspace(database.prisma, owner); await resolvePersonalWorkspace(database.prisma, fallback);
    await database.prisma.workspace.update({ where: { id: workspace.id }, data: { name: "CosyHousePrints demo" } });
    await database.prisma.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: fallback.id, role: "operator" } });
    const shops = createShopRepository(database.prisma);
    const shopA = await shops.create(owner, workspace.id, { name: "Shop A - Etsy direct" }), shopB = await shops.create(owner, workspace.id, { name: "Shop B - DoodleFleet" });
    const setup = createShopSetupService({ database: database.prisma });
    for (const shop of [shopA, shopB]) await setup.save(owner, workspace.id, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
    directory = await mkdtemp(join(tmpdir(), "doodlefleet-supplier-demo-"));
    const stateFile = join(directory, "state.json");
    const setMode = (mode) => writeFile(stateFile, JSON.stringify({ purpose: "doodlefleet-local-supplier-demo", mode }));
    await setMode("healthy");
    if (stopping) return;
    const environment = { ...process.env, DATABASE_URL: database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: authSecret, PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY: encryptionKey, AUTH_TRUST_RAILWAY_PROXY: "false", DOODLEFLEET_SUPPLIER_DEMO_STATE_FILE: stateFile, ETSY_APP_ACCESS_LEVEL: "disabled" };
    for (const name of ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ETSY_CLIENT_ID", "ETSY_SHARED_SECRET", "ETSY_REDIRECT_URI", "ETSY_TOKEN_ENCRYPTION_KEY", "ETSY_APP_APPROVAL_REFERENCE", "ETSY_APP_APPROVED_AT", "ETSY_APP_APPROVED_SCOPES", "ETSY_ALLOWED_USER_IDS", "ETSY_ALLOWED_ETSY_USER_IDS", "R2_ACCOUNT_ID", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_JURISDICTION"]) environment[name] = "";
    child = spawn(process.execPath, ["--import", pathToFileURL(join(root, "scripts/helpers/printshrimp-demo-preload.mjs")).href, join(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const childExited = once(child, "exit");
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (value) => { runtimeLog = (runtimeLog + value.toString()).slice(-40_000); });
    await waitForServer(child, baseURL);
    if (stopping) return;
    if (smoke) {
      const signedIn = await auth.handler(new Request(baseURL + "/api/auth/sign-in/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": "192.0.2.31" }, body: JSON.stringify({ email: owner.email, password: fixturePassword }) }));
      assert.equal(signedIn.status, 200); const cookie = signedIn.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
      const endpoint = (shop) => baseURL + `/api/workspaces/${workspace.id}/shops/${shop.id}/supplier-connection`;
      async function request(shop, body, suffix = "") {
        const response = await fetch(endpoint(shop) + suffix, { method: body ? "POST" : "GET", headers: { cookie, ...(body ? { origin: baseURL, "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        assert.equal(response.status, 200, "The local demo API must return a safe successful result."); return response.json();
      }
      let current = await request(shopB, { action: "connect", accountReference: "Demo supplier account - merchant recorded", apiKey: fixtureKey, requestKey: randomUUID() });
      assert.equal(current.account.status, "connected"); assert.equal(current.account.providerFunding.status, "unverified"); const connectionId = current.account.id;
      for (const shop of [shopA, shopB]) {
        let view = await request(shop);
        view = await request(shop, { action: "save", expectedVersion: view.configuration.version, connectionId, submissionOwner: shop === shopA ? "Etsy direct integration" : "DoodleFleet", paymentOwner: "Demo Merchant", paymentMode: "wallet", fallbackOwnerId: fallback.id, submissionRoute: shop === shopA ? "etsy_direct" : "peppypress", directForwarding: shop === shopA ? "active" : "inactive" });
        view = await request(shop, { action: "confirm_routing", expectedVersion: view.configuration.version, reference: "Local fixture: merchant checked this exact shop's external routing.", checkedAt: new Date(Date.now() - 1000).toISOString() });
        await request(shop, { action: "record_funding", expectedVersion: view.configuration.version, status: "confirmed", reference: "Local fixture: externally checked wallet and account auto-pay on; no real payment.", autoPayment: "on", checkedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() });
      }
      assert.equal((await request(shopA, null, "/release")).eligible, false); assert.equal((await request(shopB, null, "/release")).eligible, true);
      const old = await request(shopB); await setMode("credentials-failed"); current = await request(shopB, { action: "check" });
      assert.equal(current.account.checkOutcome, "unauthorized"); assert.equal(current.account.lastSuccessfulCheck, old.account.lastSuccessfulCheck); assert.equal((await request(shopB, null, "/release")).eligible, false);
      current = await request(shopB, { action: "record_funding", expectedVersion: current.configuration.version, status: "failed", reference: "Local fixture: independent manual funding failure.", autoPayment: "on", checkedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() });
      await setMode("healthy"); await request(shopB, { action: "check" });
      const held = await request(shopB, null, "/release"); assert.equal(held.eligible, false); assert.ok(held.holds.some((hold) => hold.code === "manual_funding_failed")); assert.ok(!held.holds.some((hold) => hold.code === "connection_check_failed"));
      for (const path of [`/workspaces/${workspace.id}/connections`, `/workspaces/${workspace.id}/shops/${shopB.id}/connections/printshrimp`]) {
        const page = await fetch(baseURL + path, { headers: { cookie } }); assert.equal(page.status, 200);
        const html = await page.text(); assert.ok(html.includes("CosyHousePrints demo")); assert.ok(!html.includes(fixtureKey)); assert.ok(!html.includes("ps1."));
      }
      assert.ok(!JSON.stringify(current).includes(fixtureKey)); assert.ok(!runtimeLog.includes(fixtureKey)); assert.ok(!runtimeLog.includes(encryptionKey));
      assert.equal(await database.prisma.order.count(), 0); assert.equal(await database.prisma.marketplaceConnection.count(), 0);
      console.log("Supplier demo smoke passed: shared account, independent routes and release holds verified with fixtures."); return;
    }
    console.log(`Open ${baseURL}/workspaces/${workspace.id}/connections`);
    console.log(`Fixture Owner: ${owner.email} / ${fixturePassword}`);
    console.log(`Optional fallback profile: ${fallback.email} / ${fixturePassword}`);
    console.log("Use only the public fake supplier key documented in the README. The fixture refuses every other key and every supplier write.");
    console.log("Console commands: healthy, credentials-failed, permission-failed, unavailable, rate-limited, quit. Press Ctrl+C to remove all demo data.");
    consoleInput = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    consoleInput.on("line", (line) => {
      const mode = line.trim(); if (mode === "quit") { stop(); return; }
      if (!["healthy", "credentials-failed", "permission-failed", "unavailable", "rate-limited"].includes(mode)) { console.log("Choose one of the documented local fixture commands."); return; }
      void setMode(mode).then(() => console.log(`Fixture mode: ${mode}. Click Check PrintShrimp connection to record this result.`)).catch(stop);
    });
    consoleInput.on("close", stop);
    await Promise.race([stopped, childExited]);
  } catch {
    console.error("The supplier demo could not finish. Check the production build and local test prerequisites; disposable data will be cleaned.");
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); consoleInput?.close();
    await stopChild(child); await database?.close();
    if (directory) {
      const actual = await realpath(directory), temporary = await realpath(tmpdir());
      if (dirname(actual).toLowerCase() !== temporary.toLowerCase() || !basename(actual).startsWith("doodlefleet-supplier-demo-")) throw new Error("Refusing an unexpected demo cleanup path.");
      await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    console.log("Disposable supplier demo stopped and its data removed.");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => {
  console.error("Supplier demo cleanup could not finish. Check local temporary processes and rerun the disposable fixture."); process.exitCode = 1;
});
