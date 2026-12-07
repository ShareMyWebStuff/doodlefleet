import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer as httpServer, request as httpRequest } from "node:http";
import { createServer as httpsServer } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createTestDatabase } from "../tests/helpers/database.ts";
import { shopFirstBrowserFixtures, shopFirstEtsyFixture } from "../tests/helpers/shop-first-browser-fixtures.ts";

// Production UI + real sessions/OAuth state/PKCE, with Etsy intercepted locally.
// Run after npm run build. This never reads or modifies the development database.
await access(resolve(".next/BUILD_ID"));
const artifacts = resolve("docs/verification/shop-first"); await mkdir(artifacts, { recursive: true });
const scratch = await mkdtemp(join(tmpdir(), "doodlefleet-shop-first-"));
const report = { checks: [], screenshots: [], viewports: [], oauthScopes: [], browserErrors: [], externalRequests: [], manualChecks: ["Screen-reader spoken announcements", "Forced colours and browser zoom"] };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), exec = promisify(execFile), etsy = shopFirstEtsyFixture();
let database, backend, browser, proxy, provider, cdp, baseURL = "", stage = "isolated fixture", nextUserId = "100001", oauthNumber = 0;
async function port() { const server = createServer(); await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }); const value = server.address().port; await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); return value; }
async function until(check, name, timeout = 30000) { stage = name; const end = Date.now() + timeout; while (Date.now() < end) { const value = await check(); if (value) return value; await sleep(80); } throw new Error("Timed out: " + name); }
function pass(name, detail = {}) { report.checks.push({ name, ...detail }); console.log("PASS " + name); }
async function stop(child) { if (!child || child.exitCode !== null || child.signalCode !== null) return true; child.kill(); await Promise.race([once(child, "exit"), sleep(5000)]); return child.exitCode !== null || child.signalCode !== null; }
class CDP {
  constructor(socket) {
    this.socket = socket; this.number = 0; this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === "Fetch.requestPaused") void this.intercept(message).catch(() => { report.browserErrors.push("Fixture interception failed (private details omitted)"); });
      if (message.id) { const item = this.pending.get(message.id); if (!item) return; clearTimeout(item.timer); this.pending.delete(message.id); if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result); }
      if (message.method === "Runtime.exceptionThrown" || message.method === "Runtime.consoleAPICalled" && message.params.type === "error") report.browserErrors.push("Browser runtime error (private details omitted)");
    });
    socket.addEventListener("close", () => { for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error("Fixture browser closed")); } this.pending.clear(); });
  }
  send(method, params = {}, sessionId = this.sessionId) { return new Promise((resolve, reject) => { const id = ++this.number, timer = setTimeout(() => { this.pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 15000); this.pending.set(id, { resolve, reject, timer }); this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
  async intercept(message) {
    const { requestId, request } = message.params, url = new URL(request.url);
    if (url.origin === baseURL) return this.send("Fetch.continueRequest", { requestId }, message.sessionId);
    if (url.origin === "https://www.etsy.com" && url.pathname === "/oauth/connect") {
      const redirect = new URL(url.searchParams.get("redirect_uri")), scopes = (url.searchParams.get("scope") ?? "").split(" "), code = `fixture-code-${++oauthNumber}`;
      assert.equal(redirect.origin, baseURL); assert.equal(redirect.pathname, "/api/etsy/callback"); assert.ok(url.searchParams.get("state"));
      etsy.register(code, nextUserId, scopes, url.searchParams.get("code_challenge"));
      redirect.search = new URLSearchParams({ code, state: url.searchParams.get("state"), iss: "https://openapi.etsy.com" }).toString();
      report.oauthScopes.push({ etsyUserId: nextUserId, scopes });
      return this.send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [{ name: "Location", value: redirect.href }, { name: "Cache-Control", value: "no-store" }] }, message.sessionId);
    }
    if (url.hostname === "i.etsystatic.com" && url.pathname.startsWith("/fixture/")) return this.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "image/png" }], body: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=" }, message.sessionId);
    report.externalRequests.push(url.origin + url.pathname); return this.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, message.sessionId);
  }
  async evaluate(expression) { const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error("Browser evaluation failed"); return result.result.value; }
  run(fn, ...args) { return this.evaluate("(" + fn.toString() + ")(..." + JSON.stringify(args) + ")"); }
  async viewport(width) { await this.send("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: false }); }
  async identity(identity) { await this.send("Network.clearBrowserCookies"); await this.send("Network.setCookies", { cookies: identity.cookie.split("; ").map((part) => { const index = part.indexOf("="); return { name: part.slice(0, index), value: part.slice(index + 1), url: baseURL, secure: true, httpOnly: true, sameSite: "Lax" }; }) }); }
  async navigate(path) { await this.run(() => { window.__shopFirstNavigation = true; }); await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => window.__shopFirstNavigation === undefined && location.pathname === path.split("?")[0] && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.querySelector("h1")), path), "rendered " + path.split("?")[0]); await this.run(() => document.fonts.ready); }
  async path(path) { await until(() => this.run((path) => location.pathname === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.querySelector("h1")), path), "route " + path); }
  async press(key, modifiers = 0) { const keys = { Tab: ["Tab", 9], Enter: ["Enter", 13], Escape: ["Escape", 27], Home: ["Home", 36], ArrowDown: ["ArrowDown", 40], ArrowUp: ["ArrowUp", 38], " ": ["Space", 32], a: ["KeyA", 65] }, [code, number] = keys[key]; await this.send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}) }); await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers }); await sleep(25); }
  async target(selector) { for (let step = 0; step < 180; step++) { if (await this.run((selector) => document.activeElement?.matches(selector) && document.activeElement.getBoundingClientRect().height > 0, selector)) return; await this.press("Tab"); } throw new Error("Keyboard target was not reached"); }
  async activate(selector) { await this.target(selector); await this.press("Enter"); }
  async textControl(selector, text) { await this.target(selector); await this.press("a", 2); await this.send("Input.insertText", { text }); }
  async exact(selector, text) { return this.run((selector, text) => { document.querySelectorAll('[data-shop-first-target]').forEach((element) => element.removeAttribute('data-shop-first-target')); const target = [...document.querySelectorAll(selector)].find((element) => element.getBoundingClientRect().height > 0 && element.textContent.trim() === text); if (!target) return false; target.setAttribute('data-shop-first-target', ''); return true; }, selector, text); }
  async activateText(selector, text) { await until(() => this.exact(selector, text), "keyboard action " + text); await this.activate("[data-shop-first-target]"); }
  async select(selector, value) { await this.target(selector); for (let step = 0; step < 30; step++) { const data = await this.run((selector, value) => { const element = document.querySelector(selector); return { current: element.selectedIndex, target: [...element.options].findIndex((option) => option.value === value) }; }, selector, value); assert.ok(data.target >= 0); if (data.current === data.target) return; await this.press(data.current < data.target ? "ArrowDown" : "ArrowUp"); } throw new Error("Keyboard selection did not settle"); }
  async api(path, method = "GET", body) { return this.run(async (path, method, body) => { const response = await fetch(path, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}), cache: "no-store" }); return { status: response.status, body: await response.json() }; }, path, method, body); }
  async screenshot(name, full = true) { if (full) await this.run(() => scrollTo(0, 0)); const params = { format: "png", captureBeyondViewport: full }; if (full) { const { cssContentSize } = await this.send("Page.getLayoutMetrics"); params.clip = { x: 0, y: 0, width: await this.run(() => innerWidth), height: cssContentSize.height, scale: 1 }; } const shot = await this.send("Page.captureScreenshot", params); await writeFile(join(artifacts, name + ".png"), Buffer.from(shot.data, "base64")); report.screenshots.push("docs/verification/shop-first/" + name + ".png"); }
  async noOverflow(name) { const data = await this.run(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth })); assert.ok(data.document <= data.viewport && data.body <= data.viewport, "Page must not overflow horizontally"); report.viewports.push({ name, ...data }); }
  async reload() { await this.run(() => { window.__shopFirstReload = true; }); await this.send("Page.reload", { ignoreCache: true }); await until(() => this.run(() => window.__shopFirstReload === undefined && document.readyState === "complete" && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.querySelector("h1"))), "full browser refresh"); }
}
async function catalogue(actor, localShopId, expectedCount) {
  const path = `/workspaces/${actor.workspace.id}/shops/${localShopId}/listings`; await cdp.path(path);
  await until(async () => { const result = await cdp.api(`/api/workspaces/${actor.workspace.id}/shops/${localShopId}/etsy-catalogue`); return result.status === 200 && result.body.sync.status === "succeeded" && result.body.total === expectedCount; }, "read-only catalogue completed", 45000);
  await until(() => cdp.run((count) => { const main = [...document.querySelectorAll('main')].find((main) => main.getBoundingClientRect().height > 0); return main?.querySelectorAll('[data-etsy-listing-id]').length === count && main.textContent.includes('Last successful refresh:') && !main.textContent.includes('Not yet refreshed'); }, expectedCount), "visible saved catalogue");
  return path;
}
async function authorise(actor, etsyUserId, existingShopId) {
  nextUserId = etsyUserId;
  const connectPath = `/workspaces/${actor.workspace.id}/shops/connect`;
  if (await cdp.run(() => location.pathname === "/dashboard")) { await cdp.activateText('main a', "Connect my Etsy shop"); await cdp.path(connectPath); }
  else await cdp.navigate(connectPath);
  assert.equal(await cdp.run(() => Boolean(document.querySelector('[data-shop-connect-form] input[name="name"]'))), false);
  if (existingShopId) await cdp.select('[data-shop-connect-form] select[name="shopId"]', existingShopId);
  await cdp.activateText('[data-shop-connect-form] button', "Continue to Etsy");
  await until(() => cdp.run((name) => [...document.querySelectorAll('main')].some((main) => main.getBoundingClientRect().height > 0 && main.textContent.includes('Confirm the Etsy shop') && main.textContent.includes(name)), etsy.shopName(etsyUserId)), "actual Etsy shop confirmation");
  await cdp.activateText('main button', "Confirm this Etsy shop and connect");
  const connection = await until(() => database.prisma.etsyShopConnection.findFirst({ where: { workspaceId: actor.workspace.id, etsyUserId, status: "connected" } }), "verified local Etsy shop");
  return { connection, path: await catalogue(actor, connection.shopId, etsyUserId === "100004" ? 0 : 2) };
}
async function switchShop(id, path) {
  const selector = '[data-seller-header] select[aria-label="Switch shop"]'; await cdp.target(selector);
  const indices = await cdp.run((selector, id) => { const element = document.querySelector(selector); return { current: element.selectedIndex, target: [...element.options].findIndex((option) => option.value === id) }; }, selector, id); assert.ok(indices.target >= 0);
  for (let step = 0; step < Math.abs(indices.target - indices.current); step++) await cdp.press(indices.target > indices.current ? "ArrowDown" : "ArrowUp");
  await cdp.path(path); await until(() => cdp.run((selector, id) => document.querySelector(selector)?.value === id, selector, id), "shop switcher matches listing rows");
}
async function authoriseCapability(actor, shopId, userId, label, summary) {
  await cdp.navigate(`/workspaces/${actor.workspace.id}/shops/${shopId}/connections`);
  if (summary) await cdp.activateText('main summary', summary);
  nextUserId = userId; await cdp.activateText('main button', label);
  await until(() => cdp.exact('main button', "Confirm this Etsy shop and connect"), "explicit additional Etsy consent confirmation");
  await cdp.activateText('main button', "Confirm this Etsy shop and connect"); await catalogue(actor, shopId, 2);
}
async function lifecycle(rowId, action, width, options = {}) {
  const row = `[data-etsy-listing-id="${rowId}"]`, before = etsy.writes().length;
  await cdp.activateText(`${row} button`, action);
  await until(() => cdp.run(() => Boolean(document.querySelector('dialog[open]'))), "named Etsy confirmation dialog");
  assert.equal(await cdp.run((name) => { const dialog = document.querySelector('dialog[open]'); return dialog.textContent.includes(name) && dialog.textContent.includes('Sunshine nursery print'); }, etsy.shopName(options.userId)), true);
  assert.equal(etsy.writes().length, before, "Opening confirmation must not write Etsy");
  await cdp.noOverflow("lifecycle-dialog-" + width); await cdp.screenshot(`lifecycle-confirmation-${width}`, false);
  await cdp.target('dialog[open] input[type="checkbox"]'); await cdp.press(" ");
  await cdp.activateText('dialog[open] button', action);
  await until(() => cdp.run(() => !document.querySelector('dialog[open]')), "Etsy action confirmation settled");
  if (options.uncertain) return;
  const expected = action === "Deactivate on Etsy" ? "Inactive on Etsy" : "Active on Etsy";
  await until(() => cdp.run((row, expected) => [...document.querySelectorAll(row)].some((element) => element.getBoundingClientRect().height > 0 && element.textContent.includes(expected)), row, expected), "provider-confirmed Etsy status");
}
try {
  const backendPort = await port(), publicPort = await port(), providerPort = await port(), secret = randomBytes(48).toString("hex"), encryptionKey = randomBytes(32).toString("base64");
  baseURL = `https://localhost:${publicPort}`;
  const certificate = join(scratch, "localhost.pem"), key = join(scratch, "localhost-key.pem");
  await exec(process.env.OPENSSL_PATH ?? "C:/Program Files/Git/usr/bin/openssl.exe", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", certificate, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { windowsHide: true });
  database = await createTestDatabase(); const fixture = await shopFirstBrowserFixtures(database, baseURL, secret);
  provider = httpServer((request, response) => { void etsy.handle(request, response).catch(() => { if (!response.headersSent) response.writeHead(500, { "content-type": "application/json" }); response.end('{"error":"Fixture provider failed"}'); }); }); await new Promise((resolve, reject) => { provider.once("error", reject); provider.listen(providerPort, "127.0.0.1", resolve); });
  proxy = httpsServer({ key: await readFile(key), cert: await readFile(certificate) }, (request, response) => { const forwarded = httpRequest({ hostname: "127.0.0.1", port: backendPort, method: request.method, path: request.url, headers: { ...request.headers, host: `localhost:${publicPort}`, "x-forwarded-host": `localhost:${publicPort}`, "x-forwarded-proto": "https" } }, (upstream) => { response.writeHead(upstream.statusCode ?? 502, upstream.headers); upstream.pipe(response); }); forwarded.on("error", () => { response.writeHead(502); response.end("Fixture server unavailable"); }); request.pipe(forwarded); }); await new Promise((resolve, reject) => { proxy.once("error", reject); proxy.listen(publicPort, "127.0.0.1", resolve); });
  const preload = join(scratch, "etsy-fixture-fetch.mjs");
  await writeFile(preload, `const original=globalThis.fetch;globalThis.fetch=(input,init)=>{let u;try{u=new URL(input instanceof Request?input.url:String(input));}catch{return original(input,init);}if(['api.etsy.com','openapi.etsy.com'].includes(u.hostname)){u.protocol='http:';u.hostname='127.0.0.1';u.port='${providerPort}';return original(u,init);}if(!['localhost','127.0.0.1'].includes(u.hostname))throw new Error('Live provider request disabled');return original(input,init);};`);
  backend = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(backendPort)], { windowsHide: true, stdio: "ignore", env: { ...process.env, DATABASE_URL: database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: secret, NODE_EXTRA_CA_CERTS: certificate, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_APP_ACCESS_LEVEL: "seller", ETSY_CLIENT_ID: "shop-first-fixture-key", ETSY_SHARED_SECRET: "shop-first-fixture-secret", ETSY_REDIRECT_URI: baseURL + "/api/etsy/callback", ETSY_TOKEN_ENCRYPTION_KEY: encryptionKey, ETSY_APP_APPROVAL_REFERENCE: "Fixture-only recorded access", ETSY_APP_APPROVED_AT: "2026-12-01", ETSY_APP_APPROVED_SCOPES: "shops_r listings_r listings_w listings_d", ETSY_ALLOWED_USER_IDS: [fixture.mobile.identity.id, fixture.desktop.identity.id, fixture.existing.identity.id, fixture.foreign.identity.id].join(","), ETSY_ALLOWED_ETSY_USER_IDS: "100001,100002,100003,100004,100005" } });
  await until(async () => { if (backend.exitCode !== null) throw new Error("Fixture app exited"); try { return (await fetch(`http://127.0.0.1:${backendPort}/sign-in`)).ok; } catch { return false; } }, "production fixture server", 40000);
  const chromePort = await port(), executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable);
  browser = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--ignore-certificate-errors", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${chromePort}`, `--user-data-dir=${join(scratch, "chrome-profile")}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
  const version = await until(async () => { try { return await (await fetch(`http://127.0.0.1:${chromePort}/json/version`)).json(); } catch { return null; } }, "fixture Chrome");
  const socket = new WebSocket(version.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); }); cdp = new CDP(socket);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" }, null), attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null); cdp.sessionId = attached.sessionId;
  for (const domain of ["Runtime", "Page", "Network", "Accessibility"]) await cdp.send(domain + ".enable"); await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/*", requestStage: "Request" }] });
  for (const width of [360, 1280]) {
    const actor = width === 360 ? fixture.mobile : fixture.desktop, userId = width === 360 ? "100001" : "100003", secondUserId = width === 360 ? "100002" : "100004";
    await cdp.viewport(width); await cdp.identity(actor.identity); await cdp.navigate("/dashboard");
    assert.equal(await cdp.run(() => document.querySelector('#shop-start-heading')?.textContent), "Do you already have a shop?"); await cdp.noOverflow("onboarding-" + width); await cdp.screenshot("onboarding-" + width);
    const writesBeforeImport = etsy.writes().length, first = await authorise(actor, userId), firstId = first.connection.shopId, rowId = etsy.firstListingId(userId), row = `[data-etsy-listing-id="${rowId}"]`;
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: actor.workspace.id } }), 0); assert.equal(await database.prisma.product.count({ where: { workspaceId: actor.workspace.id } }), 0); assert.equal(await database.prisma.artwork.count({ where: { workspaceId: actor.workspace.id } }), 0);
    assert.equal(await database.prisma.shop.count({ where: { workspaceId: actor.workspace.id } }), 1); assert.equal((await database.prisma.shop.findUniqueOrThrow({ where: { id: firstId } })).name, etsy.shopName(userId));
    assert.equal(etsy.writes().length, writesBeforeImport); assert.equal(await cdp.run((row) => document.querySelector(row)?.textContent.includes('Active on Etsy') && document.querySelector(row)?.textContent.includes('SKU: No SKU supplied') && document.querySelector(row)?.textContent.includes('No local draft yet'), row), true);
    const identities = [...(await cdp.api(`/api/workspaces/${actor.workspace.id}/shops/${firstId}/etsy-catalogue`)).body.records].map((entry) => entry.externalListingId).sort();
    const batches = await database.prisma.etsyImportBatch.count({ where: { workspaceId: actor.workspace.id, shopId: firstId } }); await cdp.reload(); await catalogue(actor, firstId, 2); assert.equal(await database.prisma.etsyImportBatch.count({ where: { workspaceId: actor.workspace.id, shopId: firstId } }), batches);
    await cdp.noOverflow("catalogue-" + width); await cdp.screenshot("catalogue-" + width); pass(`New seller connects and sees unmatched active Etsy catalogue without prerequisites or marketplace writes at ${width}`, { shopId: firstId });
    await cdp.textControl('main input[name="q"]', "Forest"); await cdp.select('main select[name="state"]', "inactive"); await cdp.activateText('main button', "Apply listing filters"); await until(() => cdp.run(() => location.search.includes('state=inactive') && [...document.querySelectorAll('main')].some((main) => main.getBoundingClientRect().height > 0 && main.querySelectorAll('[data-etsy-listing-id]').length === 1 && main.textContent.includes('Inactive on Etsy'))), "keyboard Etsy filters"); await cdp.noOverflow("filters-" + width); await cdp.screenshot("filters-" + width); pass(`Search and Etsy status filters work by keyboard at ${width}`);
    await cdp.navigate(first.path); await catalogue(actor, firstId, 2); etsy.interruptNextImport(); await cdp.activateText('main button', "Refresh from Etsy"); await until(() => cdp.exact('main button', "Retry Etsy import"), "interrupted import retry"); await cdp.activateText('main button', "Retry Etsy import"); await catalogue(actor, firstId, 2); assert.deepEqual((await cdp.api(`/api/workspaces/${actor.workspace.id}/shops/${firstId}/etsy-catalogue`)).body.records.map((entry) => entry.externalListingId).sort(), identities); assert.equal(etsy.writes().length, writesBeforeImport); pass(`Interrupted refresh retries with stable Etsy identities and zero marketplace writes at ${width}`);
    await cdp.navigate(`/workspaces/${actor.workspace.id}/shops/setup`); await cdp.textControl('#local-shop-name', "Second local shop"); await cdp.activateText('main button', "Save local shop");
    const secondId = await until(() => cdp.run(() => /\/shops\/([^/]+)\/setup$/u.exec(location.pathname)?.[1]), "new local shop setup"); const second = await authorise(actor, secondUserId, secondId); assert.equal(second.connection.shopId, secondId); assert.equal(await database.prisma.shop.count({ where: { workspaceId: actor.workspace.id } }), 2);
    await switchShop(firstId, first.path); await catalogue(actor, firstId, 2); await switchShop(secondId, second.path); await catalogue(actor, secondId, secondUserId === "100004" ? 0 : 2); await cdp.noOverflow("switcher-" + width); await cdp.screenshot("switched-shop-" + width); pass(`Visible shop switcher changes catalogue and actions together at ${width}`);
    if (secondUserId === "100004") { assert.equal(await cdp.run(() => [...document.querySelectorAll('main')].some((main) => main.getBoundingClientRect().height > 0 && main.textContent.includes('Your Etsy shop has no listings yet') && [...main.querySelectorAll('a')].some((link) => link.textContent === 'Create a listing'))), true); pass("Empty Etsy shop offers Create a listing"); }
    await switchShop(firstId, first.path); await catalogue(actor, firstId, 2);
    await authoriseCapability(actor, firstId, userId, "Authorise Etsy listing state changes");
    assert.ok(report.oauthScopes.at(-1).scopes.includes("listings_w") && !report.oauthScopes.at(-1).scopes.includes("listings_d"));
    const before = etsy.listing(rowId); await lifecycle(rowId, "Deactivate on Etsy", width, { userId }); await lifecycle(rowId, "Reactivate on Etsy", width, { userId }); const after = etsy.listing(rowId); assert.deepEqual(after, before); pass(`Deactivate/reactivate preserve external ID, copy, inventory and images at ${width}`);
    stage = "missing separate deletion consent";
    const beforePermission = etsy.writes().length; const missing = await cdp.api(`/api/workspaces/${actor.workspace.id}/shops/${firstId}/etsy-listings/${rowId}/lifecycle`, "POST", { action: "delete", requestKey: randomUUID() }); assert.equal(missing.status, 409); assert.match(missing.body.error, /Authorise the requested listing operation/u); assert.equal(etsy.writes().length, beforePermission);
    await authoriseCapability(actor, firstId, userId, "Authorise separate Etsy deletion permission", "Permanent deletion permission");
    assert.ok(report.oauthScopes.at(-1).scopes.includes("listings_d") && report.oauthScopes.at(-1).scopes.includes("listings_w"));
    await cdp.activateText(`${row} summary`, "More listing actions"); await cdp.activateText(`${row} button`, "Delete permanently from Etsy"); await until(() => cdp.run(() => Boolean(document.querySelector('dialog[open]'))), "permanent delete confirmation");
    assert.equal(await cdp.run((name) => { const dialog = document.querySelector('dialog[open]'); return dialog.textContent.includes(name) && dialog.textContent.includes('Sunshine nursery print') && dialog.textContent.includes('permanent and cannot be undone'); }, etsy.shopName(userId)), true); await cdp.noOverflow("delete-dialog-" + width); await cdp.screenshot("delete-confirmation-" + width, false); const cancelWrites = etsy.writes().length; await cdp.activateText('dialog[open] button', "Cancel"); assert.equal(etsy.writes().length, cancelWrites); assert.equal(etsy.listing(rowId).deleted, undefined); pass(`Deletion requires separate consent and named confirmation; keyboard Cancel sends no write at ${width}`);
    if (width === 360) {
      etsy.makeNextPatchUncertain(); await lifecycle(rowId, "Deactivate on Etsy", width, { userId, uncertain: true }); await until(() => cdp.exact(`${row} button`, "Check saved result with Etsy"), "uncertain provider result reconciliation"); const beforeReconcile = etsy.writes().length; await cdp.activateText(`${row} button`, "Check saved result with Etsy"); await until(() => cdp.run((row) => document.querySelector(row)?.textContent.includes('Inactive on Etsy'), row), "reconciled provider state"); assert.equal(etsy.writes().length, beforeReconcile); pass("Uncertain fixture provider response requires read-only reconciliation before success");
    } else {
      await cdp.activateText(`${row} button`, "Delete permanently from Etsy"); await until(() => cdp.run(() => Boolean(document.querySelector('dialog[open]'))), "fresh permanent delete confirmation"); await cdp.target('dialog[open] input[type="checkbox"]'); await cdp.press(" "); await cdp.activateText('dialog[open] button', "Delete permanently from Etsy"); await until(() => cdp.run((row) => document.querySelector(row)?.textContent.includes('Deleted from Etsy'), row), "provider-confirmed deletion tombstone"); assert.equal(etsy.listing(rowId).deleted, true); await cdp.activateText('main button', "Refresh from Etsy"); await until(() => cdp.exact('main button', "Refresh from Etsy"), "refresh after deletion"); assert.equal(await cdp.run((row) => document.querySelector(row)?.textContent.includes('Deleted from Etsy'), row), true); pass("Confirmed fixture deletion retains local identity and tombstone after refresh");
    }
    await switchShop(secondId, second.path); await catalogue(actor, secondId, secondUserId === "100004" ? 0 : 2);
    await cdp.navigate("/sign-in"); await cdp.textControl('#email', actor.identity.email); await cdp.textControl('#password', fixture.password); await cdp.activateText('main button', "Log in"); await cdp.path(second.path); await catalogue(actor, secondId, secondUserId === "100004" ? 0 : 2); pass(`Subsequent sign-in reopens the exact last accessible shop at ${width}`);
  }
  await cdp.viewport(1280); await cdp.identity(fixture.existing.identity); const existing = await authorise(fixture.existing, "100005", fixture.existingShop.id); assert.equal(existing.connection.shopId, fixture.existingShop.id); assert.equal(await database.prisma.shop.count({ where: { workspaceId: fixture.existing.workspace.id } }), 1); assert.equal(await database.prisma.listing.count({ where: { workspaceId: fixture.existing.workspace.id } }), 0); pass("An existing local shop connects by exact ID without creating another shop or draft");
  await cdp.identity(fixture.foreign.identity); await cdp.navigate("/dashboard"); const beforeForeign = etsy.requests.length; const forbiddenRead = await cdp.api(`/api/workspaces/${fixture.existing.workspace.id}/shops/${existing.connection.shopId}/etsy-catalogue`); assert.equal(forbiddenRead.status, 403); const forbiddenWrite = await cdp.api(`/api/workspaces/${fixture.existing.workspace.id}/shops/${existing.connection.shopId}/etsy-listings/${etsy.firstListingId('100005')}/lifecycle`, "POST", { action: "deactivate", requestKey: randomUUID() }); assert.equal(forbiddenWrite.status, 403); assert.equal(etsy.requests.length, beforeForeign); pass("Another seller cannot read or change a shop by supplying its IDs");
  assert.equal(report.browserErrors.length, 0); assert.equal(report.externalRequests.length, 0); report.fixtureMarketplaceWrites = etsy.writes(); report.ok = true;
} catch (error) {
  report.ok = false; report.failedStage = stage; report.error = error instanceof assert.AssertionError ? error.message : "Shop-first browser journey did not complete"; report.errorType = error instanceof Error ? error.name : "UnknownError"; process.exitCode = 1;
  if (cdp) await cdp.screenshot("journey-failure", false).catch(() => {});
} finally {
  const errors = [];
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(1500)]).catch(() => {}); cdp.socket.close(); }
  if (!await stop(browser)) errors.push("Fixture browser exit was not confirmed");
  for (const server of [proxy, provider]) if (server?.listening) { server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve)); }
  if (!await stop(backend)) errors.push("Fixture app exit was not confirmed");
  try { await database?.close(); } catch { errors.push("Disposable database cleanup failed"); }
  try { const actual = await realpath(scratch); assert.equal(dirname(actual), await realpath(tmpdir())); assert.ok(basename(actual).startsWith("doodlefleet-shop-first-")); if (!errors.length) await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } catch { errors.push("Fixture profile cleanup failed"); }
  report.runtimeCleaned = errors.length === 0; if (errors.length) { report.cleanupErrors = errors; report.ok = false; process.exitCode = 1; }
  await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2)); console.log("SHOP_FIRST_REPORT " + join(artifacts, "report.json"));
}
