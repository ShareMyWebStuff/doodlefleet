import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Uses the same real Chrome/CDP keyboard approach as accessibility-journeys.mjs.
// Build first. Never generate Prisma or rebuild with this disposable DB open.
const args = process.argv.slice(2);
if (args.length) throw new Error("Usage: npm run verify:catalogue-impact");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-catalogue-impact-browser-"));
const report = { checks: [], focus: [], accessibility: [], viewports: [], screenshots: [], announcements: [], requests: [], browserErrors: [], blockedExternalRequests: 0, manualChecks: ["NVDA/JAWS or VoiceOver spoken output and reading order", "High-contrast/forced-colours, zoom and magnification", "Touch interaction"] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const originalFetch = globalThis.fetch;
let providerFixture, fixture, nextProcess, browserProcess, cdp, profile, baseURL = "", currentStage = "Preparing isolated fixture";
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered catalogue impact route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
        const state = await this.run(() => { const element = document.activeElement, style = getComputedStyle(element), box = element.getBoundingClientRect(); return { focusVisible: element.matches(":focus-visible"), indicator: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 || style.boxShadow !== "none", inViewport: Math.min(box.bottom, innerHeight) - Math.max(box.top, 0) >= Math.min(44, box.height) && box.left >= 0 && box.right <= innerWidth, fullyInViewport: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth }; });
        assert.ok(state.focusVisible && state.indicator && state.inViewport, "Reachable visible keyboard focus: " + label); report.focus.push({ label, ...state }); return;
      }
      await this.press("Tab");
    }
    throw new Error("Keyboard target was not reachable");
  }
  async fill(selector, value, label) { await this.target(selector, label); await this.press("a", 2); await this.send("Input.insertText", { text: value }); }
  async enter(selector, label) { await this.target(selector, label); await this.press("Enter"); }
  async choose(selector, value, label) { await this.target(selector, label); for (let step = 0; step < 20; step++) { const state = await this.run((selector, value) => { const element = document.querySelector(selector); return { current: element.selectedIndex, desired: [...element.options].findIndex((option) => option.value === value) }; }, selector, value); assert.ok(state.desired >= 0); if (state.current === state.desired) return; await this.press(state.current < state.desired ? "ArrowDown" : "ArrowUp"); } throw new Error("Keyboard option was not reachable"); }
  async checkbox(selector, value, label) { await this.target(selector, label); if (await this.run((selector) => document.querySelector(selector).checked, selector) !== value) await this.press("Space"); }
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
  await providerFixture?.close(); providerFixture = null; await fixture?.close(); fixture = null; globalThis.fetch = originalFetch;
  if (profile) { const actual = await realpath(profile).catch(() => null); if (actual) { assert.equal(relative(await realpath(artifacts), actual), basename(profile)); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } profile = null; }
}

try {
  const appPort = await port(); baseURL = `http://127.0.0.1:${appPort}`;
  const { createCatalogueImpactFixture } = await import("../tests/helpers/catalogue-impact-fixtures.ts");
  const { catalogueBrowserStorage } = await import("../tests/helpers/catalogue-impact-browser-storage.mjs");
  const { createRenderWorker } = await import("../lib/render-jobs/worker.ts");
  fixture = await createCatalogueImpactFixture(baseURL); providerFixture = await catalogueBrowserStorage(fixture.store.objects);
  const wid = fixture.workspace.id, sourceId = fixture.original.version.id, replacementId = fixture.replacement.version.id, beforeWrites = fixture.connection.remote.calls.length;
  const oldListing = await fixture.catalogue.library.get(fixture.owner, wid, fixture.live.draft.listing.id), oldHero = oldListing.assessment.media.items[0];
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers disabled."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs"); await writeFile(preload, providerFixture.preload);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360);
  const newPath = `/workspaces/${wid}/catalogue-impact/new?${new URLSearchParams({ sourceKind: "template_version", sourceId, operation: "replace" })}`;
  const options = await fixture.database.prisma.mockupTemplateVersion.findUniqueOrThrow({ where: { id: sourceId } });
  const templatePath = `/workspaces/${wid}/mockup-templates/${options.templateId}`;
  await cdp.navigate(`/workspaces/${wid}/mockup-templates`);
  await cdp.enter(`main li:has(h2 a[href="${templatePath}"]) form button`, "Review archive impact from the template library"); await visible("Choose the intended change");
  assert.equal(await cdp.run(() => document.querySelector('select[name="operation"]').value), "archive");
  await cdp.navigate(templatePath + `?version=${sourceId}`); await visible("Viewing immutable version 1"); await visible("Saved version impact");
  passed("Library archive opens impact review and exact source links open the retained template version");
  await cdp.enter(`main a[href="${newPath}"]`, "Open impact preview from the saved light-oak template version"); await visible("Choose the intended change");
  await cdp.accessible('select[name="replacementId"]', "Exact replacement version");
  await cdp.choose('select[name="replacementId"]', replacementId, "Choose the exact saved replacement version");
  await cdp.enter('[data-testid="impact-preview-form"] button[type="submit"]', "Preview the affected drafts, live listing and retained sources");
  await visible("Affected records"); const previewId = await cdp.run(() => location.pathname.split("/").at(-1));
  const initial = await json(fixture.owner, `workspaces/${wid}/catalogue-impact/${previewId}`), listed = new Set(initial.preview.references.map((item) => item.listingId).filter(Boolean));
  for (const draft of [fixture.first, fixture.second, fixture.live]) assert.ok(listed.has(draft.draft.listing.id)); assert.ok(!listed.has(fixture.unrelated.draft.listing.id));
  await inspectWidths("impact-review"); await cdp.viewport(360); await cdp.screenshot("impact-review-360");
  await cdp.checkbox('[data-testid="impact-confirm-form"] input[type="checkbox"]', true, "Explicitly confirm the reviewed source and affected records");
  await cdp.enter('[data-testid="impact-confirm-form"] button[type="submit"]', "Queue new image versions without changing live media"); await visible("Change confirmed");
  const confirmed = await json(fixture.owner, `workspaces/${wid}/catalogue-impact/${previewId}`); assert.equal(confirmed.preview.status, "confirmed"); const queued = confirmed.preview.effects.filter((effect) => effect.jobId); assert.equal(queued.length, 1);
  for (let pass = 0; pass < 4; pass++) { const result = await createRenderWorker({ database: fixture.database.prisma, storage: fixture.store.storage }).runOnce(); if (!result.claimed) break; }
  await cdp.reload(); await visible("awaiting review"); passed("Keyboard template entry, exact impact review, single regeneration and persisted review progress");
  const batch = await fixture.scenes.get(fixture.owner, wid, fixture.scene.batch.id), image = batch.images[0]; assert.equal(image.current.status, "completed"); assert.equal(image.current.decision, null);
  const reviewPath = `/workspaces/${wid}/scene-images/${batch.batch.id}/review/${image.current.id}`;
  await cdp.navigate(reviewPath); await visible("Review this exact image");
  await until(() => cdp.run(() => { const checkbox = document.querySelector('main fieldset input[type="checkbox"]'); return checkbox && !checkbox.matches(':disabled') && [...document.querySelectorAll('main img')].some((image) => image.complete && image.naturalWidth > 0); }), "Private regenerated image loaded from the fixture R2 transport");
  await inspectWidths("regenerated-image-review"); await cdp.viewport(360);
  await cdp.checkbox('main fieldset input[type="checkbox"]', true, "Inspect every frame, print border and apparent print size");
  await cdp.enter('main section:last-of-type button', "Approve the exact regenerated scene checksum"); await visible("Approved this exact scene image");
  await cdp.reload(); await visible("Reviewed SHA-256"); await cdp.viewport(1280); await cdp.screenshot("approved-regenerated-scene-1280");
  const decided = await fixture.scenes.get(fixture.owner, wid, batch.batch.id); assert.equal(decided.images[0].current.decision.decision, "approved"); assert.equal(decided.images[0].current.decision.outputChecksum, image.current.result.sha256);
  const stillLive = await fixture.catalogue.library.get(fixture.owner, wid, fixture.live.draft.listing.id); assert.equal(stillLive.editor.mediaPackVersionId, oldListing.editor.mediaPackVersionId);
  const heroResponse = await fetch(baseURL + oldHero.url, { headers: { cookie: fixture.owner.cookie } }); assert.equal(heroResponse.status, 200); assert.equal(createHash('sha256').update(Buffer.from(await heroResponse.arrayBuffer())).digest('hex'), oldHero.checksum);
  assert.ok(providerFixture.reads() > 0); passed("Regenerated private image loads, receives exact-file approval and leaves the live gallery unchanged");
  await api(fixture.stranger, `workspaces/${wid}/catalogue-impact/${previewId}`, "GET", undefined, 403);
  const reads = providerFixture.reads(), heroURL = new URL(oldHero.url, baseURL); await api(fixture.stranger, heroURL.pathname.slice('/api/'.length) + heroURL.search, "GET", undefined, 403); assert.equal(providerFixture.reads(), reads);
  assert.equal(fixture.connection.remote.calls.length, beforeWrites); assert.equal(externalRequests, 0); assert.equal(report.browserErrors.length, 0);
  passed("Cross-workspace impact and private file access denied; zero Etsy writes and zero live provider requests");
  report.result = "passed"; report.storageReads = providerFixture.reads(); report.scope = "Production routes, keyboard impact confirmation, real durable worker and approved image review using a read-only local R2 transport fixture.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, privateFixtureReads: providerFixture.reads(), etsyWrites: 0, liveRequests: externalRequests }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
