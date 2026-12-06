import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Uses the same real Chrome/CDP keyboard approach as accessibility-journeys.mjs.
// Build first. Never generate Prisma or rebuild with this disposable DB open.
const args = process.argv.slice(2);
if (args.length) throw new Error("Usage: npm run verify:product-feeds");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-product-feeds-browser-"));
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
    await this.send("Network.setCookies", { cookies: identity.cookie.split(";").filter((part) => part.includes("=")).map((part) => { const value = part.trim(), split = value.indexOf("="); return { name: value.slice(0, split), value: value.slice(split + 1), url: baseURL, path: "/", secure: false, httpOnly: true, sameSite: "Lax" }; }) });
    return attached.sessionId;
  }
  async select(sessionId) { this.sessionId = sessionId; await this.send("Target.activateTarget", { targetId: this.targets.get(sessionId) }, null); }
  async viewport(width) { await this.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); }
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered product-feed route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
        await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); await sleep(120);
        // Textarea focus follows its caret: require the focused line to be visible,
        // while button/input checks retain a 44px visible target.
        const readState = () => this.run(() => { const element = document.activeElement, style = getComputedStyle(element), box = element.getBoundingClientRect(); return { focusVisible: element.matches(":focus-visible"), indicator: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 || style.boxShadow !== "none", inViewport: Math.min(box.bottom, innerHeight) - Math.max(box.top, 0) >= Math.min(element.matches("textarea") ? 24 : 44, box.height) && box.left >= 0 && box.right <= innerWidth, fullyInViewport: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth }; });
        let state = await readState(); if (!state.inViewport) await until(async () => { state = await readState(); return state.inViewport; }, "Native keyboard scroll settles: " + label, 3500);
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
  const { register } = await import("node:module"); register(new URL("../tests/helpers/product-feed-runtime-loader.mjs", import.meta.url));
  const { createProductFeedFixture, PRODUCT_FEED_FIXTURE_DOMAIN } = await import("../tests/helpers/product-feed-fixtures.ts");
  const { contentCalendarBrowserStorage } = await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture = await createProductFeedFixture({ baseURL }); providerFixture = await contentCalendarBrowserStorage(fixture.store.objects);
  await fixture.configure(); await fixture.checks("https://www.etsy.com/shop/CosyHousePrints"); await fixture.bind();
  const wid = fixture.workspace.id, sid = fixture.shopA.id, feedPath = `/workspaces/${wid}/shops/${sid}/product-feeds/google_merchant`, feedApi = `workspaces/${wid}/shops/${sid}/product-feeds/google_merchant`;
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers disabled."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs"); await writeFile(preload, providerFixture.preload);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360);
  const downloads = join(artifacts, "downloads"); await mkdir(downloads); await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, browserContextId: cdp.contextId }, null);
  async function openDetails(label, tag) { const selector = await cdp.run((label, tag) => { const element = [...document.querySelectorAll("main summary")].find((item) => item.textContent.includes(label)); if (!element) return null; element.dataset.fixtureDetails = tag; return `[data-fixture-details="${tag}"]`; }, label, tag); assert.ok(selector); await cdp.enter(selector, label); }
  async function dateControl(selector, at, label) { await cdp.target(selector, label); await cdp.run((selector, at) => { const element = document.querySelector(selector); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, at); element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); }, selector, at); }
  await cdp.navigate(`/workspaces/${wid}/product-feeds`); await visible("Product feeds"); await cdp.enter(`a[href="${feedPath}"]`, "Open the selected shop and feed destination"); await visible("Ineligible"); await visible("redirects to Etsy");
  let state = await json(fixture.owner, feedApi); assert.equal(state.eligibility.status, "ineligible"); assert.ok(await cdp.run(() => document.querySelector('[data-testid="feed-prepare"] button[type="submit"]').matches(':disabled')));
  await json(fixture.owner, feedApi + "/prepare", "POST", { fingerprint: state.preview.fingerprint, route: "manual", requestKey: crypto.randomUUID() }, 409);
  assert.equal(state.preview.included, 1); assert.ok(state.preview.items.some((row) => row.outcome === "excluded" && row.reasons.some((reason) => reason.field === "availability"))); assert.ok(state.preview.items.some((row) => row.outcome === "correction" && row.reasons.some((reason) => reason.field === "imageLink")));
  const pin = fixture.journey.pin, pinPath = `/workspaces/${wid}/content-calendar/entries/${pin.entry.id}`;
  await cdp.navigate(pinPath); await visible("Kingfisher"); const organicDestination = await cdp.run((expected) => [...document.querySelectorAll("main a")].map((a) => a.href).find((href) => href === expected), pin.revision.destination.url); assert.equal(organicDestination, pin.revision.destination.url);
  passed("Etsy-only checkout blocks direct feed delivery while the approved Kingfisher organic Pin keeps its Etsy destination");
  await cdp.navigate(feedPath); await visible("Direct checkout on the merchant website");
  const checkoutSummary = await cdp.run(() => { const article = [...document.querySelectorAll("main article")].find((element) => element.textContent.includes("Direct checkout on the merchant website")); article.querySelector("summary").dataset.fixtureCheckout = "true"; return '[data-fixture-checkout="true"]'; });
  await cdp.enter(checkoutSummary, "Review the checkout eligibility evidence"); await cdp.fill('[data-testid="feed-check-checkout"] [name="finalUrl"]', PRODUCT_FEED_FIXTURE_DOMAIN + "/checkout", "Record direct checkout on the verified merchant domain"); await cdp.fill('[data-testid="feed-check-checkout"] [name="reference"]', "PP053 fixture owner check of direct checkout; no live Google verification.", "Record the checkout evidence source"); await cdp.enter('[data-testid="feed-check-checkout"] button[type="submit"]', "Save the corrected checkout evidence");
  await until(async () => (await json(fixture.owner, feedApi)).eligibility.status === "eligible", "Persisted eligible checkout evidence"); await cdp.reload(); await visible("Eligible on recorded evidence");
  await cdp.enter('[data-testid="feed-prepare"] button[type="submit"]', "Prepare only the reviewed eligible item"); await visible("Awaiting manual delivery confirmation");
  await cdp.enter('[data-testid="feed-download"]', "Download the immutable reviewed TSV"); const filePath = join(downloads, "product-feed.tsv"); await until(async () => { try { await access(filePath); return true; } catch { return false; } }, "Completed private TSV download");
  state = await json(fixture.owner, feedApi); const deliveredItem = state.preview.items.find((row) => row.outcome === "included").item, text = await readFile(filePath, "utf8"), lines = text.trimEnd().split(/\r?\n/u).map((line) => line.split("\t"));
  assert.equal(lines.length, 2); const row = Object.fromEntries(lines[0].map((name, index) => [name, lines[1][index]])); assert.equal(row.id, deliveredItem.id); assert.equal(row.title, deliveredItem.title); assert.equal(row.link, deliveredItem.link); assert.equal(row.image_link, deliveredItem.imageLink); assert.equal(row.price, (deliveredItem.priceMinor / 100).toFixed(2) + " " + deliveredItem.currency); assert.equal(state.deliveries[0].status, "awaiting_confirmation");
  await cdp.fill('[data-testid="feed-confirm"] [name="reference"]', "PP053-FIXTURE-MANUAL-DELIVERY-001", "Record the destination's file receipt reference"); await dateControl('[data-testid="feed-confirm"] [name="deliveredAt"]', new Date().toISOString().slice(0, 23), "Record the actual delivery time"); await cdp.checkbox('[data-testid="feed-confirm"] [name="fullReplacementConfirmed"]', true, "Confirm full replacement of the intended owning source"); await cdp.enter('[data-testid="feed-confirm"] button[type="submit"]', "Record file delivery separately from product approval");
  await until(async () => (await json(fixture.owner, feedApi)).deliveries[0].status === "delivered", "Persisted manual destination receipt"); await cdp.reload(); await visible("File delivered");
  passed("The preview distinguishes eligible, unavailable and missing-image items; its one-item TSV matches the exact approved data and downloading remains unconfirmed");
  state = await json(fixture.owner, feedApi); const lastSuccess = state.configuration.lastSuccessfulAt, originalDelivery = state.deliveries[0];
  await openDetails("Record item approval or URL health", "health"); await cdp.choose('[data-testid="feed-health"] [name="feedItemId"]', deliveredItem.id, "Choose the exact delivered product"); await cdp.choose('[data-testid="feed-health"] [name="status"]', "disapproved", "Record destination disapproval independently"); await cdp.fill('[data-testid="feed-health"] [name="code"]', "FIXTURE_IMAGE_REVIEW", "Record the destination issue code"); await cdp.fill('[data-testid="feed-health"] [name="reference"]', "PP053-FIXTURE-ITEM-DISAPPROVAL-001", "Record the item review evidence source"); await cdp.fill('[data-testid="feed-health"] [name="notes"]', "Fixture item review requires the display-image evidence to be checked.", "Record the affected item's next action"); await cdp.enter('[data-testid="feed-health"] button[type="submit"]', "Save the item result without changing file delivery"); await visible("Item disapproved");
  await json(fixture.owner, feedApi + "/checks", "POST", { kind: "account", status: "pass", reference: "PP053 fixture account recheck for a new reviewed feed attempt.", checkedAt: new Date().toISOString(), url: "https://merchants.google.com/", finalUrl: "https://merchants.google.com/", notes: "Owner-reported fixture evidence only.", requestKey: crypto.randomUUID() });
  await cdp.reload(); await cdp.enter('[data-testid="feed-prepare"] button[type="submit"]', "Prepare a later reviewed delivery attempt"); await until(async () => (await json(fixture.owner, feedApi)).deliveries.some((delivery) => delivery.status === "awaiting_confirmation"), "Persisted later manual attempt"); await cdp.reload();
  await cdp.choose('[data-testid="feed-confirm"] [name="outcome"]', "failed", "Distinguish a failed upload from successful delivery"); await cdp.fill('[data-testid="feed-confirm"] [name="reference"]', "PP053-FIXTURE-FAILED-DELIVERY-002", "Record the failed attempt reference"); await dateControl('[data-testid="feed-confirm"] [name="deliveredAt"]', new Date().toISOString().slice(0, 23), "Record when the later upload failed"); await cdp.fill('[data-testid="feed-confirm"] [name="failureReason"]', "Fixture destination did not receive this upload. Retry the same reviewed file after checking the source.", "Record the failure and next safe action"); await cdp.enter('[data-testid="feed-confirm"] button[type="submit"]', "Retain the failed attempt and earlier successful delivery"); await until(async () => (await json(fixture.owner, feedApi)).deliveries.some((delivery) => delivery.status === "failed"), "Persisted failed upload outcome"); await cdp.reload(); await visible("Delivery failed"); await visible("Item disapproved");
  state = await json(fixture.owner, feedApi); assert.equal(state.configuration.lastSuccessfulAt, lastSuccess); assert.equal(state.deliveries.find((delivery) => delivery.id === originalDelivery.id).status, "delivered");
  await inspectWidths("feed-health-after-success-and-failure"); await cdp.viewport(360); await cdp.screenshot("feed-health-360"); await cdp.viewport(1280); await cdp.screenshot("feed-health-1280");
  await api(fixture.stranger, feedApi, "GET", undefined, 403); await api(fixture.stranger, feedApi + "/preview", "GET", undefined, 403); await api(fixture.stranger, feedApi + "/deliveries/" + originalDelivery.id + "/download", "GET", undefined, 403); await api(fixture.stranger, feedApi + "/prepare", "POST", { fingerprint: state.preview.fingerprint, route: "manual", requestKey: crypto.randomUUID() }, 403);
  const operator = await json(fixture.operator, feedApi); assert.equal(operator.permissions.canDeliver, false);
  fixture.assertNoFeedExternalRequests(); assert.equal(fixture.provider.calls.length, 0); assert.equal(externalRequests, 0); assert.equal(report.browserErrors.length, 0);
  passed("Item disapproval and a later failed attempt remain visible without moving the last successful timestamp; private preview and delivery reject another workspace");
  report.result = "passed"; report.scope = "Production owner-managed Merchant Center evidence, field-level catalogue preview, native TSV download, separate manual delivery and item-review results, retained last success and cross-workspace denial. Date/time controls use native value/input automation; other controls use keyboard events. All external destination and public URLs are fixtures; no live provider is contacted.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, liveRequests: externalRequests }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
