import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Uses the same real Chrome/CDP keyboard approach as accessibility-journeys.mjs.
// Build first. Never generate Prisma or rebuild with this disposable DB open.
const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== "--smoke")) throw new Error("Usage: node --conditions=react-server --import tsx scripts/verify-assigned-client-work.mjs [--smoke]");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-assigned-work-browser-"));
const report = { checks: [], focus: [], accessibility: [], viewports: [], screenshots: [], announcements: [], requests: [], browserErrors: [], blockedExternalRequests: 0, manualChecks: ["NVDA/JAWS or VoiceOver spoken output and reading order", "High-contrast/forced-colours, zoom and magnification", "Touch interaction"] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const originalFetch = globalThis.fetch;
let fixture, nextProcess, browserProcess, cdp, profile, baseURL = "", currentStage = "Preparing isolated fixture";
let externalRequests = 0;
async function port() { const server = createServer(); await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); }); const value = server.address().port; await new Promise((done, reject) => server.close((error) => error ? reject(error) : done())); return value; }
async function until(check, label, ms = 30_000) { currentStage = label; const end = Date.now() + ms; while (Date.now() < end) { const value = await check(); if (value) return value; await sleep(75); } throw new Error("Timed out: " + label); }
function passed(name, detail = {}) { report.checks.push({ name, ...detail }); console.log("PASS " + name); }
async function stop(child) { if (!child || child.exitCode !== null) return; child.kill(); await Promise.race([once(child, "exit"), sleep(5000)]); }

class CDP {
  constructor(socket) {
    this.socket = socket; this.next = 0; this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === "Fetch.requestPaused") { const url = new URL(message.params.request.url); const local = ["localhost", "127.0.0.1"].includes(url.hostname); if (!local) report.blockedExternalRequests++; void this.send(local ? "Fetch.continueRequest" : "Fetch.failRequest", { requestId: message.params.requestId, ...(local ? {} : { errorReason: "BlockedByClient" }) }, message.sessionId).catch(() => {}); return; }
      if (message.id) { const pending = this.pending.get(message.id); if (pending) { clearTimeout(pending.timer); this.pending.delete(message.id); if (message.error) pending.reject(new Error(message.error.message)); else pending.resolve(message.result); } }
      if (message.method === "Runtime.exceptionThrown") report.browserErrors.push("Runtime exception (private details omitted)");
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") report.browserErrors.push("Console error (private details omitted)");
      if (message.method === "Network.requestWillBeSent" && ["POST", "PATCH"].includes(message.params.request.method) && message.params.request.url.startsWith(baseURL)) report.requests.push({ method: message.params.request.method, path: new URL(message.params.request.url).pathname });
    });
    socket.addEventListener("close", () => { for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error("Browser connection closed")); } this.pending.clear(); });
  }
  send(method, params = {}, sessionId = this.sessionId) { return new Promise((done, reject) => { const id = ++this.next, timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Browser command timeout")); }, 15_000); this.pending.set(id, { resolve: done, reject, timer }); this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
  async run(fn, ...args) { const result = await this.send("Runtime.evaluate", { expression: "(" + fn.toString() + ")(..." + JSON.stringify(args) + ")", awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error("Browser evaluation failed"); return result.result.value; }
  async profile(identity, sharedContext = null) {
    const context = sharedContext ? { browserContextId: sharedContext } : await this.send("Target.createBrowserContext", {}, null), target = await this.send("Target.createTarget", { url: "about:blank", browserContextId: context.browserContextId }, null), attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null);
    this.sessionId = attached.sessionId; this.contextId = context.browserContextId;
    this.targets ??= new Map(); this.targets.set(attached.sessionId, target.targetId);
    for (const method of ["Runtime.enable", "Page.enable", "Network.enable", "Accessibility.enable"]) await this.send(method);
    await this.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/*", requestStage: "Request" }] });
    await this.send("Network.setCookies", { cookies: identity.cookie.split(";").map((part) => { const value = part.trim(), split = value.indexOf("="); return { name: value.slice(0, split), value: value.slice(split + 1), url: baseURL, path: "/", secure: false, httpOnly: true, sameSite: "Lax" }; }) });
    return attached.sessionId;
  }
  async select(sessionId) { this.sessionId = sessionId; await this.send("Target.activateTarget", { targetId: this.targets.get(sessionId) }, null); }
  async viewport(width) { await this.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); }
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered assigned client work route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
  async press(key, modifiers = 0) {
    const keys = { Tab: ["Tab", "Tab", 9], Enter: ["Enter", "Enter", 13], Escape: ["Escape", "Escape", 27], Home: ["Home", "Home", 36], ArrowDown: ["ArrowDown", "ArrowDown", 40], ArrowUp: ["ArrowUp", "ArrowUp", 38], ArrowLeft: ["ArrowLeft", "ArrowLeft", 37], ArrowRight: ["ArrowRight", "ArrowRight", 39], Backspace: ["Backspace", "Backspace", 8], Space: [" ", "Space", 32] };
    const [value, code, number] = keys[key] ?? [key, /^\d$/u.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
    await this.send("Input.dispatchKeyEvent", { type: ["Enter", "Space"].includes(key) || /^\d$/u.test(key) ? "keyDown" : "rawKeyDown", key: value, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : key === "Space" ? { text: " ", unmodifiedText: " " } : /^\d$/u.test(key) ? { text: key, unmodifiedText: key } : {}) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key: value, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers }); await sleep(40);
  }
  async target(selector, label) {
    currentStage = label;
    for (let step = 0; step < 220; step++) {
      if (await this.run((selector) => document.activeElement?.matches(selector), selector)) {
        const state = await this.run(() => { const element = document.activeElement, style = getComputedStyle(element), box = element.getBoundingClientRect(); return { focusVisible: element.matches(":focus-visible"), indicator: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 || style.boxShadow !== "none", inViewport: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth }; });
        assert.ok(state.focusVisible && state.indicator && state.inViewport, "Reachable visible keyboard focus: " + label); report.focus.push({ label, ...state }); return;
      }
      await this.press("Tab");
    }
    throw new Error("Keyboard target was not reachable");
  }
  async fill(selector, value, label) { await this.target(selector, label); await this.press("a", 2); await this.send("Input.insertText", { text: value }); }
  async enter(selector, label) { await this.target(selector, label); await this.press("Enter"); }
  async choose(selector, value, label) { await this.target(selector, label); for (let step = 0; step < 20; step++) { const state = await this.run((selector, value) => { const element = document.querySelector(selector); return { current: element.selectedIndex, desired: [...element.options].findIndex((option) => option.value === value) }; }, selector, value); assert.ok(state.desired >= 0); if (state.current === state.desired) return; await this.press(state.current < state.desired ? "ArrowDown" : "ArrowUp"); } throw new Error("Keyboard option was not reachable"); }
  async reload() { await this.run(() => { window.__assignedWorkReloadMarker = true; }); await this.press("r", 2); await until(() => this.run(() => window.__assignedWorkReloadMarker === undefined && document.readyState === "complete"), "Full keyboard refresh"); }
  async observe() { await this.run(() => { window.__assignedWorkAnnouncements = { saving: false, status: false, alert: false }; const observer = new MutationObserver(() => { for (const element of document.querySelectorAll('[role="status"],[role="alert"]')) { const content = element.textContent.trim(); if (element.getAttribute("role") === "status" && content) window.__assignedWorkAnnouncements.status = true; if (content === "Saving changes...") window.__assignedWorkAnnouncements.saving = true; if (element.getAttribute("role") === "alert" && content) window.__assignedWorkAnnouncements.alert = true; } }); observer.observe(document.body, { subtree: true, childList: true, characterData: true }); }); }
  async announcements(stage) { const state = await this.run(() => window.__assignedWorkAnnouncements); report.announcements.push({ stage, ...state }); return state; }
  async accessible(selector, name) { const document = await this.send("DOM.getDocument"), selected = await this.send("DOM.querySelector", { nodeId: document.root.nodeId, selector }); const described = await this.send("DOM.describeNode", { nodeId: selected.nodeId }); const tree = await this.send("Accessibility.getPartialAXTree", { backendNodeId: described.node.backendNodeId, fetchRelatives: false }); const node = tree.nodes.find((entry) => entry.backendDOMNodeId === described.node.backendNodeId); assert.ok(node && !node.ignored && node.name.value.includes(name), "Accessible control label: " + name); report.accessibility.push({ name, role: node.role.value, required: node.properties?.find((entry) => entry.name === "required")?.value.value ?? false }); }
  async screenshot(name) { const output = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); const file = join(artifacts, name + ".png"); await writeFile(file, Buffer.from(output.data, "base64")); report.screenshots.push(file); }
  async noOverflow(stage) { const state = await this.run(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth })); report.viewports.push({ stage, ...state }); assert.ok(state.document <= state.width && state.body <= state.width, "No horizontal overflow: " + stage); }
}

async function api(actor, path, method = "GET", body, expected = 200) {
  const response = await fetch(baseURL + "/api/" + path, { method, headers: { cookie: actor.cookie, ...(method === "GET" ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert.equal(response.status, expected, "Expected scoped application API outcome (private body omitted)"); return response;
}
async function json(actor, path, method = "GET", body, expected = 200) { return (await api(actor, path, method, body, expected)).json(); }
async function visible(content) { await until(() => cdp.run((content) => [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.textContent.includes(content)), content), "Expected merchant page content"); }
async function inspectWidths(stage) { for (const width of [360, 1280]) { await cdp.viewport(width); await cdp.noOverflow(stage + "-" + width); } }
async function cleanup() {
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(2000)]).catch(() => {}); cdp.socket.close(); cdp = null; }
  await stop(browserProcess); await stop(nextProcess); browserProcess = null; nextProcess = null;
  await fixture?.close(); fixture = null; globalThis.fetch = originalFetch;
  if (profile) { const actual = await realpath(profile).catch(() => null); if (actual) { assert.equal(relative(await realpath(artifacts), actual), basename(profile)); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } profile = null; }
}

try {
  const appPort = await port(); baseURL = `http://127.0.0.1:${appPort}`;
  const { createAssignedWorkFixtureBase } = await import("../tests/helpers/assigned-client-work-fixtures.ts");
  fixture = await createAssignedWorkFixtureBase(baseURL, { proof: false });
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External calls are disabled in the assigned client browser fixture."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs");
  await writeFile(preload, `import http from 'node:http';import https from 'node:https';import {syncBuiltinESMExports} from 'node:module';for(const mod of[http,https])for(const key of['request','get']){const original=mod[key];mod[key]=function(...args){const first=args[0];let host;if(typeof first==='string'||first instanceof URL)host=new URL(first).hostname;else host=String(first?.hostname??first?.host??'localhost').split(':')[0];if(!['localhost','127.0.0.1'].includes(host))throw new Error('Live external calls disabled');return original.apply(this,args);};}syncBuiltinESMExports();const original=globalThis.fetch;globalThis.fetch=function(input,init){const url=new URL(input instanceof Request?input.url:String(input));if(!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Live external calls disabled');return original(input,init);};`);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);

  const query = "?kind=task&view=mine&q=assets&page=2", path = "/service/assigned-work" + query;
  const page2 = await json(fixture.operator, "assigned-client-work" + query), page1 = await json(fixture.operator, "assigned-client-work?kind=task&view=mine&q=assets");
  assert.equal(page2.filteredCount, 32); assert.equal(page2.rows.length, 7); assert.equal(page1.rows.length, 25);
  const a = page2.rows.find((row) => row.workspaceId === fixture.cosyWorkspace.id), b = page1.rows.find((row) => row.workspaceId === fixture.botanicalWorkspace.id); assert.ok(a && b); assert.equal(a.title, b.title);
  const sourcePath = (row) => `workspaces/${row.workspaceId}/tasks/${row.sourceId}`;
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port();
  profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const tabA = await cdp.profile(fixture.operator), sharedContext = cdp.contextId, tabB = await cdp.profile(fixture.operator, sharedContext);

  await cdp.select(tabA); await cdp.viewport(360); await cdp.navigate(path); await visible("32 matching items");
  assert.ok(await cdp.run((hiddenId) => ![...document.querySelectorAll('select[name="merchant"] option')].some((option) => option.value === hiddenId) && !document.querySelector("main").textContent.includes("PP041-HIDDEN"), fixture.hiddenWorkspace.id));
  await inspectWidths("desk-page-two"); await cdp.viewport(360);
  await cdp.accessible('main input[name="q"]', "Find work");
  const aHref = await cdp.run((id) => [...document.querySelectorAll("main a")].find((link) => link.pathname.endsWith("/work/" + id))?.getAttribute("href"), a.sourceId); assert.ok(aHref);
  const returned = new URL(aHref, baseURL).searchParams.get("deskReturnTo"); assert.ok(returned);
  for (const [key, value] of new URLSearchParams(query)) assert.equal(new URL(returned, baseURL).searchParams.get(key), value);
  await cdp.enter(`main a[href="${aHref}"]`, "Open CosyHousePrints task from filtered second page"); await visible("Completing work for CosyHousePrints");
  await inspectWidths("cosy-task"); await cdp.viewport(360);
  assert.equal(await cdp.run(() => document.querySelector('form input[name="workspaceId"]')?.value), fixture.cosyWorkspace.id);
  passed("Desk excludes the third merchant before totals and paging; keyboard entry carries merchant and return filters at 360px and desktop");

  await cdp.select(tabB); await cdp.viewport(1280); await cdp.navigate("/service/assigned-work?kind=task&view=mine&q=assets"); await visible("32 matching items");
  const bHref = await cdp.run((id) => [...document.querySelectorAll("main a")].find((link) => link.pathname.endsWith("/work/" + id))?.getAttribute("href"), b.sourceId); assert.ok(bHref);
  await cdp.enter(`main a[href="${bHref}"]`, "Open similarly named Botanical Prints task in second tab"); await visible("Completing work for Botanical Prints");
  assert.equal(await cdp.run(() => document.querySelector('form input[name="workspaceId"]')?.value), fixture.botanicalWorkspace.id);
  await cdp.select(tabA); await cdp.fill('textarea[name="evidence"]', "Fixture master reference received by CosyHousePrints only.", "CosyHousePrints completion evidence");
  await cdp.enter('form:has(textarea[name="evidence"]) button[type="submit"]', "Complete only the CosyHousePrints task");
  await until(async () => (await json(fixture.operator, sourcePath(a))).task.status === "completed", "Cosy task completion persisted");
  assert.equal((await json(fixture.operator, sourcePath(b))).task.status, "open");
  await cdp.enter('nav[aria-label="Assigned client work context"] a', "Return to the same filtered service desk page"); await visible("31 matching items");
  assert.ok(await cdp.run((query) => { const expected = new URLSearchParams(query); return [...expected].every(([key, value]) => new URLSearchParams(location.search).get(key) === value); }, query));
  passed("Two tabs in the same Operator session retain separate bound merchants; completing CosyHousePrints leaves Botanical unchanged and restores filters/page");

  await cdp.enter('#desk-exports + form button[type="submit"]', "Prepare all matching rows beyond the visible page");
  await until(() => cdp.run(() => [...document.querySelectorAll("main a")].some((link) => link.textContent.startsWith("Download prepared CSV"))), "Prepared combined export link");
  const exportPath = await cdp.run(() => [...document.querySelectorAll("main a")].find((link) => link.textContent.startsWith("Download prepared CSV")).getAttribute("href"));
  const before = await api(fixture.operator, exportPath.replace(/^\/api\//u, "")); const csv = await before.text(); assert.match(csv, /CosyHousePrints/u); assert.match(csv, /Botanical Prints/u);
  const savedId = exportPath.split("/").at(-2), exportTab = await cdp.profile(fixture.operator, sharedContext);
  await cdp.send("Page.navigate", { url: baseURL + `/api/assigned-client-work/exports/${savedId}` });
  const stale = fixture.cosyTasks.find((task) => task.id !== a.sourceId); assert.ok(stale);
  await cdp.select(tabA); await cdp.navigate(`/workspaces/${fixture.cosyWorkspace.id}/work/${stale.id}?deskReturnTo=${encodeURIComponent(returned)}`); await visible("Completing work for CosyHousePrints");
  await cdp.fill('textarea[name="evidence"]', "This already-open form must be rejected after the merchant revokes access.", "Previously open CosyHousePrints completion form");
  const staleBefore = await json(fixture.cosy, `workspaces/${fixture.cosyWorkspace.id}/tasks/${stale.id}`);
  await json(fixture.cosy, `workspaces/${fixture.cosyWorkspace.id}/people/${fixture.operator.id}`, "DELETE");
  await cdp.enter('form:has(textarea[name="evidence"]) button[type="submit"]', "Attempt stale task write after revocation");
  await until(() => cdp.run(() => [...document.querySelectorAll('[role="alert"]')].some((element) => element.textContent.trim())), "Stale task permission error announced");
  assert.equal((await json(fixture.cosy, `workspaces/${fixture.cosyWorkspace.id}/tasks/${stale.id}`)).task.version, staleBefore.task.version);
  await api(fixture.operator, exportPath.replace(/^\/api\//u, ""), "GET", undefined, 403);
  await api(fixture.operator, `assigned-client-work/exports/${savedId}`, "GET", undefined, 403);
  await cdp.select(exportTab); await cdp.send("Page.reload");
  await until(() => cdp.run(() => document.body.textContent.includes("no longer authorised")), "Previously opened export metadata denied after revocation");
  await cdp.select(tabA); await cdp.navigate("/service/assigned-work?kind=task&view=all&q=assets"); await visible("16 matching items");
  assert.ok(await cdp.run(() => !document.querySelector("main").textContent.includes("CosyHousePrints") && document.querySelector("main").textContent.includes("Botanical Prints")));
  await cdp.screenshot("desk-after-revocation-360"); passed("Revocation denies a stale browser form and already prepared combined export on fresh requests; desk removes the merchant and its totals");

  await cdp.select(tabB); await cdp.fill('textarea[name="evidence"]', "The still-authorised Botanical Prints master reference remains valid.", "Other merchant completion after CosyHousePrints revocation");
  await cdp.enter('form:has(textarea[name="evidence"]) button[type="submit"]', "Complete Botanical Prints using its own existing tab");
  await until(async () => (await json(fixture.operator, sourcePath(b))).task.status === "completed", "Other merchant task remains writable");
  assert.equal((await fixture.tasks.get(fixture.operator, fixture.personalWorkspace.id, fixture.personalTask.id)).status, "open");
  passed("The second merchant tab and Operator personal workspace still work after independent client revocation");
  assert.equal(externalRequests, 0); assert.equal(fixture.externalCalls(), 0); assert.equal(report.blockedExternalRequests, 0);
  assert.deepEqual(report.browserErrors, []);
  report.ok = true; report.summary = { authorisedMerchantsInitially: 2, inaccessibleMerchants: 1, initialTaskRows: 32, secondPageRows: 7, sameSessionTabs: 3, viewportWidths: [360, 1280], completedOnlyFirstMerchantBeforeRevocation: true, staleFormDenied: true, preparedExportDeniedAfterRevocation: true, remainingMerchantRows: 16, otherMerchantAndPersonalWorkspaceAccessible: true, externalProviderRequests: 0 };
} catch (error) {
  report.ok = false; report.failedStage = currentStage; report.errorType = error instanceof Error ? error.name : "UnknownError"; report.error = "Assigned client browser journey did not complete; private exception details omitted."; process.exitCode = 1;
  if (cdp) {
    report.routeDiagnostic = await cdp.run(() => ({ pathname: location.pathname, search: location.search, readyState: document.readyState, title: document.title, main: Boolean(document.querySelector("main")), heading: document.querySelector("main h1")?.textContent ?? null })).catch(() => ({ unavailable: true }));
    await cdp.screenshot("assigned-work-browser-failure").catch(() => {});
  }
  if (error instanceof Error && /^(?:Timed out:|Browser command timeout|Browser connection closed|Browser evaluation failed)/u.test(error.message)) report.commandFailure = error.message;
} finally {
  await cleanup(); assert.equal(dirname(await realpath(artifacts)), await realpath(tmpdir())); assert.ok(basename(artifacts).startsWith("doodlefleet-assigned-work-browser-"));
  report.runtimeCleaned = true; await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  const next = JSON.parse(await readFile(join(root, "node_modules/next/package.json"), "utf8")).version;
  const safe = { generatedAt: new Date().toISOString(), environment: { node: process.version, next, platform: process.platform, architecture: process.arch, application: "Production next start with disposable PostgreSQL and external-network fences", browser: "Headless Chrome, same Operator browser context with independent merchant tabs" }, ok: report.ok, checks: report.checks, focus: report.focus, accessibility: report.accessibility, viewports: report.viewports, browserMutationRequests: report.requests.length, browserErrors: report.browserErrors, blockedExternalRequests: report.blockedExternalRequests, summary: report.summary ?? null, ...(report.ok ? {} : { failedStage: report.failedStage, error: report.error }), runtimeCleaned: report.runtimeCleaned, manualChecks: report.manualChecks, screenshots: report.screenshots.map((file) => basename(file)) };
  await mkdir(join(root, "docs/verification"), { recursive: true });
  await writeFile(join(root, "docs/verification/pp041-browser-results.json"), JSON.stringify(safe, null, 2) + "\n");
  console.log("ASSIGNED_WORK_BROWSER_REPORT " + join(artifacts, "report.json"));
}

