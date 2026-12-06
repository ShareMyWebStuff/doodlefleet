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
if (args.length) throw new Error("Usage: npm run verify:portfolio");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-portfolio-browser-"));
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered portfolio route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  const { createPortfolioFixture } = await import("../tests/helpers/portfolio-fixtures.ts");
  const { portfolioBrowserStorage } = await import("../tests/helpers/portfolio-browser-storage.mjs");
  const { createPortfolioService } = await import("../lib/portfolio/service.ts");
  fixture = await createPortfolioFixture(baseURL); providerFixture = await portfolioBrowserStorage(fixture.store.objects);
  const wid = fixture.workspace.id, portfolio = createPortfolioService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  await portfolio.grantOperator(fixture.owner, wid, { userId: fixture.operator.id, expiresAt: new Date(fixture.now().getTime() + 7 * 86_400_000).toISOString(), canPublish: true, reason: "PP061 isolated browser publication scope", requestKey: crypto.randomUUID() });
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers disabled."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs"); await writeFile(preload, providerFixture.preload);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, ...providerFixture.environment, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_API_KEY: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port(); profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const operatorTab = await cdp.profile(fixture.operator); await cdp.select(operatorTab); await cdp.viewport(360);
  const base = `/workspaces/${wid}/portfolio`, originalCaption = "A Kingfisher print presented in a light-oak frame.", revisedCaption = "A revised private caption for the Kingfisher room example.";
  await cdp.navigate(base); await visible("Prepare a private example");
  await cdp.accessible('[name="publicTitle"]', "Public title"); await cdp.fill('[name="publicTitle"]', "Kingfisher light-oak room study", "Name the public portfolio example");
  await cdp.fill('[name="caption"]', originalCaption, "Write the exact public caption"); await cdp.fill('[name="altText"]', "Kingfisher wall print shown in a light-oak frame in a room.", "Describe the image accessibly");
  await cdp.choose('[name="source"]', `scene:${fixture.sceneRevision.id}`, "Select the exact approved Kingfisher scene version");
  await cdp.enter('[data-testid="portfolio-editor"] button[type="submit"]', "Save the image and wording privately"); await visible("Private preview");
  const exampleId = await cdp.run(() => location.pathname.split("/").at(-1)), path = `${base}/${exampleId}`, endpoint = `workspaces/${wid}/portfolio/${exampleId}`;
  await until(() => cdp.run(() => [...document.querySelectorAll('main img')].some((img) => img.complete && img.naturalWidth > 0)), "Private derivative loads through authenticated application route");
  let publicRows = await (await fetch(baseURL + "/api/portfolio")).json(); assert.equal(publicRows.examples.length, 0); await inspectWidths("private-portfolio-preview"); await cdp.viewport(360); await cdp.screenshot("private-portfolio-360");
  passed("Keyboard private preparation pins an approved scene, while the unapproved example remains absent publicly");
  const ownerTab = await cdp.profile(fixture.owner); await cdp.select(ownerTab); await cdp.viewport(360); await cdp.navigate(path); await visible("Merchant consent and public-use rights");
  await cdp.fill('[name="rightsReference"]', "Merchant-owned Kingfisher master and explicit room-photo and overlay public-use permission, fixture reference PP061.", "Record the rights basis for every composite element");
  await cdp.fill('[name="consentScope"]', "I permit this exact display image, title, caption and accessible description on DoodleFleet's product design section for Etsy. No buyer details or private downloads are included.", "Record the merchant's exact public-use consent");
  await cdp.checkbox('[name="publicUseConfirmed"]', true, "Attest to the exact public image and copy"); await cdp.enter('[data-testid="portfolio-consent"] button[type="submit"]', "Record merchant consent"); await visible("Merchant consent recorded");
  await cdp.enter('[data-testid="portfolio-approval"] button[type="submit"]', "Approve the exact saved image and wording"); await visible("Decision saved against this exact image and wording");
  await cdp.select(operatorTab); await cdp.reload(); await visible("Publish the approved example"); await cdp.checkbox('[data-testid="portfolio-publish"] input[type="checkbox"]', true, "Confirm publication after merchant review"); await cdp.enter('[data-testid="portfolio-publish"] button[type="submit"]', "Publish the approved portfolio version"); await visible("Approved example published");
  const visitorTab = await cdp.profile({ cookie: "" }); await cdp.select(visitorTab); await cdp.viewport(360); await cdp.navigate("/"); await visible(originalCaption); await cdp.send("Page.navigate", { url: baseURL + "/#design" });
  await until(() => cdp.run(() => { const image = document.querySelector('#design img[alt="Kingfisher wall print shown in a light-oak frame in a room."]'); return image && image.complete && image.naturalWidth > 0; }), "Signed-out visitor receives only the approved display image");
  publicRows = await (await fetch(baseURL + "/api/portfolio")).json(); assert.equal(publicRows.examples.length, 1); const displayURL = publicRows.examples[0].imageUrl;
  const display = await fetch(baseURL + displayURL); assert.equal(display.status, 200); assert.match(display.headers.get("cache-control"), /no-store/u);
  const reads = providerFixture.reads(), optimizer = "/_next/image?" + new URLSearchParams({ url: displayURL, w: "640", q: "75" }); assert.equal((await fetch(baseURL + optimizer)).status, 400); assert.equal(providerFixture.reads(), reads);
  const serialized = JSON.stringify(publicRows); for (const marker of ["PRIVATE_BUYER", "PRIVATE_ADDRESS", "PRIVATE_PERSONALISATION", "artwork-versions/", "scene-images/", "/api/workspaces/", "rightsReference", "consentScope", "sourceKey", "objectKey"]) assert.ok(!serialized.includes(marker));
  await inspectWidths("published-service-example"); await cdp.viewport(360); await cdp.screenshot("published-portfolio-360");
  await cdp.enter('#design figure a[href="/#enquiry"]', "Reach the existing shop enquiry from the published example");
  await until(() => cdp.run(() => { const box = document.querySelector("#enquiry").getBoundingClientRect(); return box.top >= -1 && box.top < 220; }), "Public enquiry anchor finishes scrolling");
  await cdp.fill('#enquiry [name="name"]', "Portfolio browser visitor", "Enter an enquiry name"); await cdp.fill('#enquiry [name="email"]', "portfolio-browser-before@example.test", "Enter the first enquiry email"); await cdp.choose('#enquiry [name="stage"]', "starting", "Choose the current shop stage"); await cdp.fill('#enquiry [name="message"]', "I would like help preparing a Kingfisher shop range.", "Describe the requested shop support"); await cdp.enter('#enquiry button[type="submit"]', "Submit the existing public enquiry"); await visible("Your enquiry has been saved.");
  passed("Merchant consent and approval allow only the public derivative/copy; image optimization is blocked and the existing enquiry saves");
  await cdp.select(operatorTab); await cdp.navigate(path); await visible("Revise the example"); await cdp.fill('[data-testid="portfolio-editor"] [name="caption"]', revisedCaption, "Revise the caption privately"); await cdp.fill('[name="changeSummary"]', "Updated caption for a fresh merchant review.", "Explain the draft revision"); await cdp.enter('[data-testid="portfolio-editor"] button[type="submit"]', "Save a revised example without replacing the public version"); await visible("Private saved version 2");
  publicRows = await (await fetch(baseURL + "/api/portfolio")).json(); assert.equal(publicRows.examples[0].caption, originalCaption); assert.equal(publicRows.examples[0].imageUrl, displayURL);
  await cdp.select(ownerTab); await cdp.navigate(path); await visible("Withdraw consent"); await cdp.fill('[data-testid="portfolio-withdraw"] [name="reason"]', "Merchant withdraws public display permission for this example.", "Record the merchant withdrawal"); await cdp.enter('[data-testid="portfolio-withdraw"] button[type="submit"]', "Withdraw consent and remove the public example"); await visible("Consent withdrawn.");
  assert.equal((await fetch(baseURL + displayURL)).status, 404); assert.equal((await fetch(baseURL + displayURL, { method: "HEAD" })).status, 404); assert.equal((await fetch(baseURL + optimizer)).status, 400);
  assert.equal((await (await fetch(baseURL + "/api/portfolio")).json()).examples.length, 0);
  const history = await json(fixture.owner, endpoint); assert.equal(history.version.number, 2); assert.ok(history.decisions.some((decision) => decision.version === 1 && decision.decision === "approved")); assert.ok(history.consents.some((consent) => consent.withdrawnAt));
  await cdp.select(visitorTab); await cdp.navigate("/"); await cdp.reload(); await visible("No approved example is published here yet."); assert.equal(await cdp.run((caption) => document.querySelector('main').textContent.includes(caption), originalCaption), false);
  await cdp.fill('#enquiry [name="name"]', "Portfolio visitor after withdrawal", "Enter the second enquiry name"); await cdp.fill('#enquiry [name="email"]', "portfolio-browser-after@example.test", "Enter the second enquiry email"); await cdp.choose('#enquiry [name="stage"]', "starting", "Choose the second enquiry stage"); await cdp.fill('#enquiry [name="message"]', "Please discuss shop support despite there being no current portfolio example.", "Describe the enquiry after consent withdrawal"); await cdp.enter('#enquiry button[type="submit"]', "Submit an enquiry after withdrawal"); await visible("Your enquiry has been saved.");
  assert.equal(await fixture.database.prisma.shopEnquiry.count({ where: { email: { in: ["portfolio-browser-before@example.test", "portfolio-browser-after@example.test"] } } }), 2);
  passed("A caption draft keeps the approved public wording; consent withdrawal kills copied GET/HEAD URLs while both enquiries persist");
  await api(fixture.stranger, endpoint, "GET", undefined, 403); assert.equal(externalRequests, 0); assert.equal(fixture.networkRequests(), 0); assert.equal(report.browserErrors.length, 0);
  passed("Cross-workspace private access is denied, with no live provider requests or browser errors");
  report.result = "passed"; report.storageReads = providerFixture.reads(); report.displayWrites = providerFixture.writes(); report.scope = "Production private review and public services, exact consent/approval, revocable display-image bytes and unchanged enquiry submission, using local R2 fixtures.";
  await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ artifactDirectory: artifacts, checks: report.checks.length, focusChecks: report.focus.length, viewportChecks: report.viewports.length, displayWrites: providerFixture.writes(), liveRequests: externalRequests }));
} catch (error) {
  report.result = "failed"; report.stage = currentStage; report.error = "Browser verification failed; private response bodies omitted.";
  if (cdp) await cdp.screenshot("failure").catch(() => {}); await writeFile(join(artifacts, "results.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ stage: currentStage, error: error instanceof Error ? error.message : "Verification failure", artifactDirectory: artifacts })); process.exitCode = 1;
} finally { await cleanup(); }
