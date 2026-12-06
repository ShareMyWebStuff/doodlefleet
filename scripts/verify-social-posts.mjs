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
if (args.length) throw new Error("Usage: npm run verify:social-posts");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-social-posts-browser-"));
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered social publication route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  const { register } = await import("node:module");
  register(new URL("../tests/helpers/social-post-runtime-loader.mjs", import.meta.url));
  const { createSocialPostFixture } = await import("../tests/helpers/social-post-fixtures.ts");
  const { contentCalendarBrowserStorage } = await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture = await createSocialPostFixture({ baseURL, grantOperator: false }); providerFixture = await contentCalendarBrowserStorage(fixture.store.objects);
  const wid = fixture.workspace.id; assert.ok(fixture.pin);
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers disabled."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs"); await writeFile(preload, providerFixture.preload);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360);
  const base = `/workspaces/${wid}/content-calendar/entries`, pinPath = `${base}/${fixture.pin.entry.id}`, pinPost = pinPath + "/publication", pinApi = `workspaces/${wid}/content-calendar/entries/${fixture.pin.entry.id}/publication`, instagramApi = `workspaces/${wid}/content-calendar/entries/${fixture.instagram.entry.id}/publication`;
  async function dateControl(selector, at, label) { await cdp.target(selector, label); await cdp.run((selector, at) => { const element = document.querySelector(selector); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, at); element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); }, selector, at); }
  await cdp.navigate(`/workspaces/${wid}/social-posting-access`); await visible("Grant account-specific access");
  await cdp.choose('[name="userId"]', fixture.operator.id, "Select the named posting Operator"); await cdp.choose('[name="channel"]', "pinterest", "Limit posting access to Pinterest"); await cdp.fill('[name="account"]', fixture.pin.revision.content.account, "Limit the grant to the exact intended account"); await dateControl('[name="expiresAt"]', "2031-12-31T23:59:59.000", "Set the account grant expiry"); await cdp.enter('[data-testid="social-grant"] button[type="submit"]', "Grant posting and response access"); await visible("Posting and response access granted");
  const operatorTab = await cdp.profile(fixture.operator); await cdp.select(operatorTab); await cdp.viewport(360);
  const downloads = join(artifacts, "downloads"); await mkdir(downloads); await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, browserContextId: cdp.contextId }, null);
  await cdp.navigate(pinPath); await visible("Posting and responses"); await cdp.enter(`a[href="${pinPost}"]`, "Open posting from the approved calendar entry"); await visible("Prepare publication");
  assert.equal(await cdp.run(() => [...document.querySelector('[name="route"]').options].length), 1, "Production exposes only manual posting without a permitted live provider");
  await cdp.enter('[data-testid="social-prepare"] button[type="submit"]', "Prepare the approved manual posting pack"); await visible("Awaiting manual publication confirmation");
  await cdp.enter('[data-testid="social-download-pack"]', "Download the exact approved posting pack");
  const zipPath = join(downloads, "approved-social-post.zip"); await until(async () => { try { await access(zipPath); return true; } catch { return false; } }, "Completed private ZIP download");
  const { readSocialPostingZip } = await import("../tests/helpers/social-post-archive.ts"), files = readSocialPostingZip(await readFile(zipPath));
  assert.equal(files.get("caption.txt").toString("utf8"), fixture.pin.revision.content.copy); assert.equal(files.get("alt-text.txt").toString("utf8"), fixture.pin.revision.content.altText); assert.equal(files.get("destination.txt").toString("utf8"), fixture.pin.revision.destination.url); assert.equal(files.get("account.txt").toString("utf8"), fixture.pin.revision.content.account);
  assert.equal((await import("node:crypto")).createHash("sha256").update(files.get("creative.png")).digest("hex"), fixture.pin.revision.creative.sha256);
  assert.equal((await json(fixture.operator, pinApi)).attempt.status, "awaiting_confirmation");
  passed("The owner grants one account, the Operator prepares and downloads the exact approved pack, and downloading leaves publication unconfirmed");
  await openDetails("Reconcile an existing post", "reconcile");
  await cdp.target('[data-testid="social-record-existing"] [name="reference"]', "Reach the evidence field for an already-existing manual post");
  await cdp.accessible('[data-testid="social-record-existing"] [name="reference"]', "Reconciliation evidence or reference");
  await cdp.enter('[data-fixture-details="reconcile"]', "Close manual reconciliation without changing the post");
  assert.equal((await json(fixture.operator, pinApi)).attempt.status, "awaiting_confirmation");
  const pinURL = "https://www.pinterest.com/pin/905200001/";
  await cdp.fill('[data-testid="social-confirm"] [name="publicPostUrl"]', pinURL, "Record the public Pin URL separately from Etsy"); await dateControl('[data-testid="social-confirm"] [name="publishedAt"]', new Date().toISOString().slice(0, 23), "Record the actual posting time"); await cdp.fill('[data-testid="social-confirm"] [name="reference"]', "PP052 fixture manual posting confirmation on the intended Pinterest account.", "Record manual posting evidence"); await cdp.checkbox('[data-testid="social-confirm"] [name="accountConfirmed"]', true, "Confirm the intended account and exact posted content"); await cdp.enter('[data-testid="social-confirm"] button[type="submit"]', "Confirm manual publication");
  await until(async () => (await json(fixture.operator, pinApi)).attempt.status === "published", "Persisted manual publication confirmation"); await cdp.reload(); await visible("Published");
  const links = await cdp.run(() => ({ post: document.querySelector('[data-testid="public-social-post"]').href, listing: document.querySelector('[data-testid="post-listing-destination"]').href })); assert.equal(links.post, pinURL); assert.equal(links.listing, fixture.pin.revision.destination.url); assert.notEqual(links.post, links.listing);
  async function openDetails(label, tag) { const selector = await cdp.run((label, tag) => { const element = [...document.querySelectorAll("main summary")].find((item) => item.textContent.includes(label)); if (!element) return null; element.dataset.fixtureDetails = tag; return `[data-fixture-details="${tag}"]`; }, label, tag); assert.ok(selector); await cdp.enter(selector, label); }
  await openDetails("Record a comment or manual reference", "comment"); await cdp.fill('[data-testid="social-comment"] [name="reference"]', "PP052-FIXTURE-PIN-COMMENT-001", "Record the stable comment reference"); await cdp.fill('[data-testid="social-comment"] [name="body"]', "Does this come framed?", "Record the comment that needs a response"); await cdp.enter('[data-testid="social-comment"] button[type="submit"]', "Record the post-specific comment");
  await until(async () => (await json(fixture.operator, pinApi)).comments.length === 1, "Persisted one referenced comment"); await cdp.choose('[data-testid="social-response-task"] [name="assigneeId"]', fixture.operator.id, "Assign the response to the permitted Operator"); await cdp.enter('[data-testid="social-response-task"] button[type="submit"]', "Create one assigned response task");
  let state = await until(async () => { const result = await json(fixture.operator, pinApi); return result.comments[0]?.task ? result : false; }, "Persisted assigned comment task"); const task = state.comments[0].task;
  await cdp.enter(`a[href="${task.href}"]`, "Open the assigned response in My work"); await visible("Social response task");
  const commentHref = pinPost + "#comment-" + state.comments[0].id; await cdp.enter(`a[href="${commentHref}"]`, "Return to the exact post and comment"); await visible("Does this come framed?");
  passed("The public Pin and Etsy destination stay separate, and the assigned response task links back to the exact post and comment");
  await openDetails("Record a post-specific measurement", "metric"); await cdp.fill('[data-testid="social-metric"] [name="clicks"]', "0", "Record a reported zero without treating it as missing"); await cdp.fill('[data-testid="social-metric"] [name="source"]', "Pinterest post analytics, fixture observation", "Record the post-specific measurement source"); await cdp.fill('[data-testid="social-metric"] [name="reference"]', "PP052-FIXTURE-PIN-CLICKS-001", "Record the measurement reference"); await cdp.enter('[data-testid="social-metric"] button[type="submit"]', "Save the zero-click measurement"); await visible("0 clicks"); await inspectWidths("manual-post-and-response"); await cdp.viewport(360); await cdp.screenshot("manual-pin-360");
  const instagramPrepare = { revision: fixture.instagram.revision.number, fingerprint: fixture.instagram.revision.fingerprint, route: "manual", requestKey: crypto.randomUUID() };
  await json(fixture.owner, instagramApi + "/prepare", "POST", instagramPrepare); await json(fixture.owner, instagramApi + "/confirm", "POST", { publicPostUrl: "https://www.instagram.com/p/PP052_BROWSER_UNAVAILABLE/", publishedAt: new Date().toISOString(), accountConfirmed: true, account: fixture.instagram.revision.content.account, reference: "Fixture manual Instagram publication; no post-specific metric supplied.", requestKey: crypto.randomUUID() });
  await cdp.select(ownerTab); await cdp.viewport(1280); await cdp.navigate(`${base}/${fixture.instagram.entry.id}/publication`); await visible("Unavailable"); await inspectWidths("unavailable-post-metrics"); await cdp.viewport(1280); await cdp.screenshot("unavailable-metrics-1280");
  state = await json(fixture.operator, pinApi); assert.equal(state.clicks.value, 0); assert.equal((await json(fixture.owner, instagramApi)).clicks.value, null); assert.equal(await fixture.database.prisma.socialPostComment.count({ where: { attemptId: state.attempt.id } }), 1);
  await api(fixture.stranger, pinApi, "GET", undefined, 403); await api(fixture.stranger, pinApi + "/pack", "GET", undefined, 403); await api(fixture.stranger, pinApi + "/comments/" + state.comments[0].id + "/task", "POST", { assigneeId: fixture.stranger.id, requestKey: crypto.randomUUID() }, 403);
  fixture.assertNoMarketingProviderCalls(); assert.equal(fixture.provider.calls.length, 0); assert.equal(externalRequests, 0); assert.equal(report.browserErrors.length, 0);
  passed("Zero clicks and unavailable figures remain distinct, with private pack/response isolation and no live provider requests");
  report.result = "passed"; report.storageReads = providerFixture.reads(); report.scope = "Production manual posting, native ZIP download, separate public/destination URLs, response assignment and post-specific metrics. Date/time controls use native value/input automation; other controls use keyboard events. Fixture URLs are inspected as link targets; no live social page is contacted.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, liveRequests: externalRequests }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
