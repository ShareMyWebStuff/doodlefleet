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
if (args.length) throw new Error("Usage: npm run verify:marketing-email");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-marketing-email-browser-"));
const report = { checks: [], focus: [], accessibility: [], viewports: [], screenshots: [], announcements: [], requests: [], browserErrors: [], blockedExternalRequests: 0, manualChecks: ["NVDA/JAWS or VoiceOver spoken output and reading order", "High-contrast/forced-colours, zoom and magnification", "Touch interaction"] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const originalFetch = globalThis.fetch;
let mailProxy, providerFixture, fixture, nextProcess, browserProcess, cdp, profile, baseURL = "", currentStage = "Preparing isolated fixture";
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path.split("#")[0] && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered marketing-email route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
async function cleanup() {
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(2000)]).catch(() => {}); cdp.socket.close(); cdp = null; }
  await stop(browserProcess); await stop(nextProcess); browserProcess = null; nextProcess = null;
  if (mailProxy) { await new Promise((done) => mailProxy.close(done)); mailProxy = null; }
  await providerFixture?.close(); providerFixture = null; await fixture?.close(); fixture = null; globalThis.fetch = originalFetch;
  if (profile) { const actual = await realpath(profile).catch(() => null); if (actual) { assert.equal(relative(await realpath(artifacts), actual), basename(profile)); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } profile = null; }
}

try {
  const appPort = await port(); baseURL = `http://127.0.0.1:${appPort}`;
  const { register } = await import("node:module"); register(new URL("../tests/helpers/marketing-email-runtime-loader.mjs", import.meta.url));
  const { createMarketingEmailFixture, marketingEmailAddresses } = await import("../tests/helpers/marketing-email-fixtures.ts");
  const { replayMarketingFixtureReceipt } = await import("../tests/helpers/marketing-email-journey.ts");
  const { contentCalendarBrowserStorage } = await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture = await createMarketingEmailFixture({ baseURL }); assert.ok(fixture.audience);
  const former = await fixture.subscribe(marketingEmailAddresses.withdrawn); await fixture.confirm(former.confirmation); await fixture.withdraw(former.unsubscribe[0]); await replayMarketingFixtureReceipt(fixture, marketingEmailAddresses.buyer);
  providerFixture = await contentCalendarBrowserStorage(fixture.store.objects);
  const { createServer: httpServer } = await import("node:http"), captured = [], emailReceipts = new Map();
  mailProxy = httpServer(async (request, response) => {
    try {
      let raw = ""; for await (const chunk of request) { raw += chunk.toString(); if (raw.length > 100_000) throw new Error("Fixture message too large."); }
      if (request.method !== "POST" || request.url !== "/emails") { response.writeHead(404, { "content-type": "application/json" }); response.end(JSON.stringify({ message: "Local fixture endpoint only." })); return; }
      const message = JSON.parse(raw), key = request.headers["idempotency-key"] ?? "confirmation-" + captured.length;
      let receipt = emailReceipts.get(key); if (!receipt) { receipt = { id: "fixture-local-email-" + (emailReceipts.size + 1) }; emailReceipts.set(key, receipt); captured.push(message); }
      response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify(receipt));
    } catch { response.writeHead(400, { "content-type": "application/json" }); response.end(JSON.stringify({ message: "Invalid local fixture request." })); }
  });
  await new Promise((done, reject) => { mailProxy.once("error", reject); mailProxy.listen(0, "127.0.0.1", done); });
  const mailOrigin = `http://127.0.0.1:${mailProxy.address().port}`;
  async function localEmailFetch(input, init) {
    const request = new Request(input, init), url = new URL(request.url);
    if (url.hostname === "api.resend.com") {
      const headers = { "content-type": "application/json", ...(request.headers.has("idempotency-key") ? { "idempotency-key": request.headers.get("idempotency-key") } : {}) };
      return originalFetch(mailOrigin + url.pathname, { method: request.method, headers, ...(["GET", "HEAD"].includes(request.method) ? {} : { body: await request.text() }) });
    }
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External email delivery disabled."); }
    return originalFetch(input, init);
  }
  globalThis.fetch = localEmailFetch;
  const storagePreload = join(artifacts, "private-storage.mjs"); await writeFile(storagePreload, providerFixture.preload);
  const preload = join(artifacts, "local-email.mjs"); await writeFile(preload, `import ${JSON.stringify(pathToFileURL(storagePreload).href)};\nconst originalFetch = globalThis.fetch; const mailOrigin = ${JSON.stringify(mailOrigin)}; let externalRequests = 0;\nglobalThis.fetch = ${localEmailFetch.toString()};\n`);
  const fakeKey = "re_pp054_local_browser_fixture", from = "DoodleFleet <newsletter@doodlefleet.example.com>";
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: fakeKey, RESEND_FROM_EMAIL: from, MARKETING_EMAIL_ENCRYPTION_KEY: fixture.encryptionKey, MARKETING_EMAIL_SUPPRESSION_KEY: fixture.suppressionKey, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const readerTab = await cdp.profile({ cookie: "" }); await cdp.select(readerTab); await cdp.viewport(360);
  const wid = fixture.workspaceId, aid = fixture.audience.audience.id, audiencePath = `/workspaces/${wid}/email-audience/${aid}`, audienceApi = `workspaces/${wid}/email-audience/${aid}`;
  await cdp.navigate(`/email/audiences/${aid}`); await visible("Hear from CosyHousePrints");
  await cdp.fill('[data-testid="email-public-signup"] [name="email"]', marketingEmailAddresses.reader, "Enter the subscriber's email independently of any purchase"); await cdp.checkbox('[name="purposes"][value="collection_news"]', true, "Choose collection news and its exact merchant wording"); await cdp.enter('[data-testid="email-public-signup"] button[type="submit"]', "Request a private email confirmation"); await visible("Check your email to confirm");
  const confirmationMessage = await until(() => captured.find((message) => String(message.subject).startsWith("Confirm your email choices")), "Locally captured confirmation email");
  const links = [...confirmationMessage.text.matchAll(/https?:\/\/\S+/gu)].map((match) => new URL(match[0])), confirmation = links.find((link) => link.pathname === "/email/confirm"), unsubscribe = links.find((link) => link.pathname === "/email/unsubscribe"); assert.ok(confirmation && unsubscribe);
  assert.equal((await json(fixture.owner, audienceApi)).counts.collectionNews, 0);
  await cdp.navigate(confirmation.pathname + confirmation.hash); await visible("Confirm only the email choices"); assert.equal((await json(fixture.owner, audienceApi)).counts.collectionNews, 0);
  await cdp.checkbox('[data-testid="email-public-confirm"] [name="confirmed"]', true, "Explicitly accept the selected merchant email permission"); await cdp.enter('[data-testid="email-public-confirm"] button[type="submit"]', "Confirm email ownership and the selected purpose"); await visible("Your email choices are confirmed"); assert.equal((await json(fixture.owner, audienceApi)).counts.collectionNews, 1);
  passed("Public opt-in identifies the merchant and exact permission, sends a local confirmation, and stays unenrolled until the recipient explicitly confirms without signing in");
  const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360); await cdp.navigate(`/workspaces/${wid}/email-audience`); await cdp.enter(`a[href="${audiencePath}"]`, "Open the merchant audience from the seller workspace"); await visible("Consent and withdrawal history");
  await cdp.fill('[data-testid="email-campaign-editor"] [name="title"]', "Botanical collection announcement", "Name the email campaign"); await cdp.fill('[data-testid="email-campaign-editor"] [name="subject"]', "Meet our botanical print collection", "Draft the reviewed subject"); await cdp.fill('[data-testid="email-campaign-editor"] [name="body"]', "Discover the new botanical print collection from CosyHousePrints. You requested collection news from this merchant.", "Draft the message separately from transactional proof messages"); await cdp.enter('[data-testid="email-campaign-editor"] button[type="submit"]', "Save the email without sending it"); await visible("Saved email and audience preview");
  const campaignId = await cdp.run(() => location.pathname.split("/").at(-1)), campaignPath = `/workspaces/${wid}/email-campaigns/${campaignId}`, campaignApi = `workspaces/${wid}/email-campaigns/${campaignId}`;
  assert.equal(await cdp.run(() => document.querySelector('[data-testid="email-eligible-count"]').textContent), "1");
  await cdp.target('[data-testid="email-request-approval"] [name="dueDate"]', "Choose when this exact email needs a decision"); await cdp.run(() => { const element = document.querySelector('[data-testid="email-request-approval"] [name="dueDate"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "2026-12-10"); element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); });
  await cdp.fill('[data-testid="email-request-approval"] [name="changeSummary"]', "Review the botanical subject, body, sender and collection-news audience permission.", "Describe the exact revision and segment under review"); await cdp.enter('[data-testid="email-request-approval"] button[type="submit"]', "Request merchant review before queueing"); await until(async () => Boolean((await json(fixture.owner, campaignApi)).revision.approval), "Persisted email approval request"); await cdp.reload();
  await cdp.fill('form:has([name="decision"]) [name="reason"]', "Approved for confirmed collection-news subscribers only.", "Record the merchant decision on this exact email"); await cdp.enter('form:has([name="decision"]) button[type="submit"]', "Approve the saved message and permission segment"); await until(async () => (await json(fixture.owner, campaignApi)).revision.approval?.status === "approved", "Persisted exact email approval"); await cdp.reload();
  await cdp.checkbox('[data-testid="email-queue"] [name="confirmed"]', true, "Review the saved approved revision and current audience"); await cdp.enter('[data-testid="email-queue"] button[type="submit"]', "Queue the frozen recipient selection"); await until(async () => (await json(fixture.owner, campaignApi)).jobs.length === 1, "Persisted one email job");
  passed("The seller previews one eligible subscriber, approves the exact subject/body/sender/segment and queues one durable job without sending a campaign email");
  await cdp.select(readerTab); await cdp.navigate(unsubscribe.pathname + unsubscribe.hash); await visible("Stop collection news"); assert.equal((await json(fixture.owner, audienceApi)).counts.collectionNews, 1);
  await cdp.checkbox('[data-testid="email-public-unsubscribe"] [name="confirmed"]', true, "Withdraw only this merchant marketing permission"); await cdp.enter('[data-testid="email-public-unsubscribe"] button[type="submit"]', "Unsubscribe without an account before the worker runs"); await visible("You are unsubscribed from this marketing permission");
  const callsBeforeWorker = captured.length;
  const { createMarketingEmailWorker } = await import("../lib/marketing-email/worker.ts"), { createResendMarketingEmailProvider } = await import("../lib/marketing-email/provider.ts");
  const worker = createMarketingEmailWorker({ database: fixture.database.prisma, crypto: fixture.crypto, baseURL, providers: [createResendMarketingEmailProvider({ apiKey: fakeKey })], now: () => new Date(), fromAddress: from, retryDelayMs: 0 });
  await worker.runOnce(); await worker.runOnce(); assert.equal(captured.length, callsBeforeWorker);
  await replayMarketingFixtureReceipt(fixture, marketingEmailAddresses.reader); assert.equal((await json(fixture.owner, audienceApi)).counts.collectionNews, 0);
  const proof = await fixture.purchased.proofService.publicGet(fixture.sharedProof.token, fixture.purchased.lineId, fixture.proofVersion.id); assert.equal(proof.status, "awaiting_buyer"); assert.equal(proof.versionId, fixture.proofVersion.id);
  await cdp.select(ownerTab); await cdp.navigate(campaignPath); await visible("1 skipped"); const state = await json(fixture.owner, campaignApi); assert.equal(state.jobs[0].skipped, 1); assert.equal(state.jobs[0].sent, 0);
  for (const width of [360, 1280]) { await cdp.viewport(width); await cdp.noOverflow("unsubscribe-before-send-" + width); } await cdp.viewport(360); await cdp.screenshot("skipped-campaign-360");
  await api(fixture.stranger, audienceApi, "GET", undefined, 403); await api(fixture.stranger, campaignApi, "GET", undefined, 403); await api(fixture.stranger, campaignApi + "/queue", "POST", { revision: state.revision.number, fingerprint: state.revision.fingerprint, providerKey: "resend", requestKey: crypto.randomUUID() }, 403);
  fixture.assertNoEmailExternalRequests(); assert.equal(externalRequests, 0); assert.equal(report.browserErrors.length, 0); assert.ok(!JSON.stringify(report).includes(marketingEmailAddresses.reader));
  passed("No-login withdrawal wins before worker handoff, causing one skip and zero campaign-provider calls; receipt replay cannot restore consent, the open proof remains valid and another workspace is denied");
  report.result = "passed"; report.scope = "Production pages and API with isolated PostgreSQL, private fixture storage and Resend HTTP intercepted to a local capture adapter. Public opt-in/confirmation/unsubscribe and owner draft/approval/queue use keyboard events; native due date uses value/input automation. No live email, buyer message, order or external provider request is made.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, liveRequests: externalRequests, campaignProviderCallsAfterWithdrawal: captured.length - callsBeforeWorker }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
