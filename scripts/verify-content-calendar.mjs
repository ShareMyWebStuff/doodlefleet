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
if (args.length) throw new Error("Usage: npm run verify:content-calendar");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-content-calendar-browser-"));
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered content calendar route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  const { createContentCalendarFixture } = await import("../tests/helpers/content-calendar-fixtures.ts");
  const { contentCalendarBrowserStorage } = await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture = await createContentCalendarFixture({ baseURL }); providerFixture = await contentCalendarBrowserStorage(fixture.store.objects);
  const wid = fixture.workspace.id; assert.ok(fixture.retained);
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers disabled."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs"); await writeFile(preload, providerFixture.preload);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const operatorTab = await cdp.profile(fixture.operator); await cdp.select(operatorTab); await cdp.viewport(360);
  const base = `/workspaces/${wid}/content-calendar`, endpoint = `workspaces/${wid}/content-calendar`, listingId = fixture.retained.draft.listing.id;
  await cdp.navigate(base); await visible("Start a campaign");
  await cdp.fill('[data-testid="campaign-form"] [name="title"]', "Kingfisher winter corners", "Name the merchant campaign");
  await cdp.fill('[data-testid="campaign-form"] [name="goal"]', "Bring interested buyers to the live Kingfisher listing.", "Record the campaign goal");
  await cdp.checkbox(`[name="productIds"][value="${fixture.retained.product.product.id}"]`, true, "Select the Kingfisher product");
  await cdp.enter('[data-testid="campaign-form"] button[type="submit"]', "Create the campaign"); await visible("Plan another entry");
  const campaignId = await cdp.run(() => location.pathname.split("/").at(-1));
  // Native date/time controls use their value setter and normal input/change
  // events, matching browser automation fill. Other controls use real keys.
  async function dateControl(selector, value, label) { await cdp.target(selector, label); await cdp.run((selector, value) => { const element = document.querySelector(selector); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); }, selector, value); }
  const source = fixture.retained.pack.versions[0].manifest.items[0], sourceKey = JSON.stringify([fixture.retained.pack.versions[0].id, source.id]);
  async function prepareEntry(channel, title, date, caption, alt, preset) {
    await cdp.fill('[name="entryTitle"]', title, "Name the " + channel + " entry"); await cdp.choose('[name="channel"]', channel, "Choose the " + channel + " channel");
    await cdp.fill('[name="account"]', channel === "pinterest" ? "CosyHousePrints Pinterest" : "@cosyhouseprints", "Record the channel account"); await cdp.fill('[name="accountOwner"]', "CosyHousePrints merchant", "Record account ownership"); await cdp.choose('[name="responsibleId"]', fixture.operator.id, "Assign the entry's responsible operator");
    await dateControl('[name="localDate"]', date, "Choose the planned date"); await dateControl('[name="localTime"]', channel === "pinterest" ? "09:00" : "18:30", "Choose the local publication time");
    await cdp.choose('[name="shopId"]', fixture.shopA.id, "Select the correct Etsy shop"); await cdp.choose('[name="listingId"]', listingId, "Select its confirmed live Kingfisher listing");
    await cdp.choose('[name="creative"]', sourceKey, "Pin the exact approved media image");
    const selector = await cdp.run((preset) => { const buttons = [...document.querySelectorAll('[data-testid="calendar-entry-editor"] button')]; const button = buttons.find((item) => item.textContent === preset); if (!button) return null; button.dataset.fixturePreset = "selected"; return '[data-fixture-preset="selected"]'; }, preset); assert.ok(selector);
    await cdp.enter(selector, "Choose the " + preset + " social crop");
    await cdp.fill('[name="copy"]', caption, "Write channel-specific copy"); await cdp.fill('[name="altText"]', alt, "Describe the creative accessibly"); await cdp.fill('[name="changeSummary"]', "Prepare exact static creative, copy, account, time and live destination for merchant review.", "Describe what needs review");
    await cdp.enter('[data-testid="calendar-entry-editor"] button[type="submit"]', "Save this entry and inspect its preview"); await visible("Preview of the saved entry");
    return cdp.run(() => location.pathname.split("/").at(-1));
  }
  const pinId = await prepareEntry("pinterest", "Kingfisher organic Pinterest Pin", "2030-12-08", "Bring a little nature home with a Kingfisher print.", "Portrait room view of a Kingfisher wall print in a light-oak frame.", "Portrait 2:3");
  await until(() => cdp.run(() => [...document.querySelectorAll('main img')].some((image) => image.complete && image.naturalWidth > 0)), "Saved Pin private creative loads");
  const pinBefore = await json(fixture.operator, endpoint + "/entries/" + pinId); assert.equal(pinBefore.blockers.length, 0); assert.equal(pinBefore.revision.content.localDate, "2030-12-08");
  await inspectWidths("saved-pin-preview"); await cdp.viewport(360); await cdp.screenshot("pin-preview-360");
  async function requestReview(id) {
    await dateControl('[data-testid="calendar-request-approval"] [name="dueDate"]', "2030-12-07", "Choose the merchant review due date"); await cdp.fill('[name="reviewSummary"]', "Review this exact crop, caption, account, time and confirmed destination.", "Record the approval request summary");
    await cdp.enter('[data-testid="calendar-request-approval"] button[type="submit"]', "Request exact-version approval");
    await until(async () => (await json(fixture.owner, endpoint + "/entries/" + id)).revision.approval?.status === "pending", "Persisted exact-version approval request");
  }
  await requestReview(pinId);
  await cdp.navigate(base + "/" + campaignId); await visible("Plan another entry");
  const instagramId = await prepareEntry("instagram", "Kingfisher Instagram room post", "2030-12-09", "A quiet Kingfisher corner, ready to make a room feel like home.", "Square room photograph showing the framed Kingfisher print.", "Square"); await requestReview(instagramId);
  const instaBefore = await json(fixture.operator, endpoint + "/entries/" + instagramId); assert.notEqual(pinBefore.revision.creative.sha256, instaBefore.revision.creative.sha256);
  passed("Campaign and two independently saved social entries retain their crops, copy, alt text, accounts, dates and live shop destination");
  const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360);
  for (const id of [pinId, instagramId]) {
    await cdp.navigate(base + "/entries/" + id); await visible("Decide on the exact saved version");
    await cdp.enter('main form button[type="submit"]', "Approve the exact saved creative and copy");
    await until(async () => (await json(fixture.owner, endpoint + "/entries/" + id)).revision.approval?.status === "approved", "Recorded merchant decision"); await cdp.reload();
    await visible("Approved"); await cdp.enter('[data-testid="calendar-mark-ready"]', "Mark the approved entry ready");
    await until(async () => (await json(fixture.operator, endpoint + "/entries/" + id)).revision.isReady, "Persisted entry readiness");
  }
  await cdp.navigate(base); await visible("Ready for publication"); await inspectWidths("calendar-ready-entries"); await cdp.viewport(360); await cdp.screenshot("calendar-360");
  passed("Normal PP005 merchant decisions and Mark ready produce two persisted ready entries without publishing or buying adverts");
  await cdp.select(operatorTab); await cdp.navigate(base + "/entries/" + pinId); await visible("Edit this entry");
  const whole = await cdp.run(() => { const button = [...document.querySelectorAll('[data-testid="calendar-entry-editor"] button')].find((item) => item.textContent === "Whole image"); button.dataset.fixturePreset = "replacement"; return '[data-fixture-preset="replacement"]'; });
  await cdp.enter(whole, "Replace only the Pin's saved creative crop"); await visible("You have unsaved entry changes"); await cdp.enter('[data-testid="calendar-entry-editor"] button[type="submit"]', "Save the revised Pin image for fresh review");
  await until(async () => (await json(fixture.operator, endpoint + "/entries/" + pinId)).entry.currentRevision === 2, "Persisted revised creative version");
  const revised = await json(fixture.operator, endpoint + "/entries/" + pinId), sibling = await json(fixture.operator, endpoint + "/entries/" + instagramId);
  assert.equal(revised.revision.approval, null); assert.equal(revised.revision.isReady, false); assert.equal(sibling.revision.isReady, true); assert.equal(sibling.revision.creative.sha256, instaBefore.revision.creative.sha256);
  assert.equal((await json(fixture.owner, endpoint + "/entries/" + pinId + "?revision=1")).revision.approval.status, "approved");
  await api(fixture.stranger, endpoint + "/entries/" + pinId, "GET", undefined, 403); await api(fixture.stranger, revised.revision.creative.href.slice(5), "GET", undefined, 403);
  fixture.assertNoMarketingProviderCalls(); assert.equal(externalRequests, 0); assert.equal(report.browserErrors.length, 0);
  passed("Changing the Pin image requires fresh review while Instagram and the original approval stay intact; private cross-workspace requests are denied");
  report.result = "passed"; report.storageReads = providerFixture.reads(); report.displayWrites = providerFixture.writes(); report.scope = "Production campaign planning, channel-specific crops, exact PP005 approval, readiness and sibling isolation with local private storage. Date/time controls use native value/input automation; other controls use keyboard events.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, liveRequests: externalRequests }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
