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
if (args.length > 1 || args.some((arg) => arg !== "--smoke")) throw new Error("Usage: node --conditions=react-server --import tsx scripts/verify-seo-review.mjs [--smoke]");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-seo-review-browser-"));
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered SEO review route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  const { seoReviewFixtureBase, SEO_FIXTURE_EDITED_TITLE, SEO_FIXTURE_SOURCE } = await import("../tests/helpers/seo-review-fixtures.ts");
  const { createSeoHttpProviderFixture } = await import("../tests/helpers/seo-review-http-provider.ts");
  fixture = await seoReviewFixtureBase(baseURL, { rich: false }); providerFixture = await createSeoHttpProviderFixture();
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External providers are disabled in the SEO review fixture."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs");
  await writeFile(preload, `import http from 'node:http';import https from 'node:https';import {syncBuiltinESMExports} from 'node:module';for(const mod of[http,https])for(const key of['request','get']){const original=mod[key];mod[key]=function(...args){const first=args[0];let host;if(typeof first==='string'||first instanceof URL)host=new URL(first).hostname;else host=String(first?.hostname??first?.host??'localhost').split(':')[0];if(!['localhost','127.0.0.1'].includes(host))throw new Error('Live external calls disabled');return original.apply(this,args);};}syncBuiltinESMExports();const original=globalThis.fetch;globalThis.fetch=function(input,init){const url=new URL(input instanceof Request?input.url:String(input));if(!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Live external calls disabled');return original(input,init);};`);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", OPENAI_API_KEY: providerFixture.key, SEO_AI_MODEL: providerFixture.model, SEO_AI_BASE_URL: providerFixture.baseURL, SEO_AI_TIMEOUT_MS: "500", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port();
  profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const tabA = await cdp.profile(fixture.owner); await cdp.select(tabA); await cdp.viewport(360);
  const wid = fixture.workspace.id, lid = fixture.listing.listing.id, library = `workspaces/${wid}/listing-library/${lid}`, seo = library + "/seo", editorPath = `/workspaces/${wid}/listings/${lid}`, seoPath = editorPath + "/seo";
  const original = await json(fixture.owner, library);
  await cdp.navigate(editorPath); await visible("SEO review");
  await cdp.enter(`main a[href="${seoPath}"]`, "Open SEO review from the saved listing editor"); await visible("Request copy proposal");
  await inspectWidths("seo-research"); await cdp.viewport(360);
  await cdp.accessible('[data-testid="seo-research-form"] input[name="phrase"]', "Keyword or phrase");
  await cdp.fill('[data-testid="seo-research-form"] input[name="phrase"]', "kingfisher bird print", "Research phrase");
  await cdp.fill('[data-testid="seo-research-form"] textarea[name="intent"]', "Find a calm unframed bird illustration for a botanical home.", "Buyer intent for the phrase");
  await cdp.fill('[data-testid="seo-research-form"] input[name="source"]', SEO_FIXTURE_SOURCE, "Seller-entered research source");
  await cdp.enter('[data-testid="seo-research-form"] button[type="submit"]', "Save sourced research without changing the listing");
  const research = await until(async () => { const data = await json(fixture.owner, seo); return data.research.find((item) => item.phrase === "kingfisher bird print"); }, "Research retained in authenticated record");
  assert.equal(research.searchVolume, null); assert.equal(research.rank, null);
  await until(() => cdp.run(() => Boolean(document.querySelector('[data-testid="seo-generate-form"] input[name="researchIds"]'))), "Saved research appears in proposal choices");
  await cdp.choose('[data-testid="seo-generate-form"] select[name="briefId"]', fixture.briefId, "Use the accepted brand brief");
  await cdp.checkbox(`[data-testid="seo-generate-form"] input[name="researchIds"][value="${research.id}"]`, true, "Select recorded research as wording guidance");
  await cdp.enter('[data-testid="seo-generate-form"] button[type="submit"]', "Request title and tags from the local fixture provider");
  await visible("Review proposed listing copy");
  assert.equal((await json(fixture.owner, library)).listing.title, original.listing.title);
  await inspectWidths("seo-proposal"); await cdp.viewport(360);
  await cdp.fill('[data-testid="seo-proposal-form"] input[name="title"]', SEO_FIXTURE_EDITED_TITLE, "Edit the proposed title");
  await cdp.choose('[data-testid="seo-proposal-form"] select[name="decision-title"]', "accept", "Accept only the edited title");
  await cdp.choose('[data-testid="seo-proposal-form"] select[name="decision-tags"]', "discard", "Discard proposed tags");
  await cdp.enter('[data-testid="seo-proposal-form"] button[type="button"]', "Check edited wording and independent field decisions");
  await until(() => cdp.run(() => Boolean(document.querySelector('[data-testid="seo-proposal-form"] button[type="submit"]:not(:disabled)'))), "Validated accepted title can be saved");
  await cdp.enter('[data-testid="seo-proposal-form"] button[type="submit"]', "Save accepted title as a local override");
  await until(async () => (await json(fixture.owner, library)).listing.title === SEO_FIXTURE_EDITED_TITLE, "Accepted title saved locally");
  await cdp.reload(); await visible("Accepted and saved locally"); await visible("Discarded - saved field retained");
  const saved = await json(fixture.owner, library);
  assert.equal(saved.editor.description, original.editor.description); assert.deepEqual(saved.editor.tags, original.editor.tags); assert.equal(saved.listing.id, original.listing.id); assert.deepEqual(saved.editor.variants, original.editor.variants);
  await cdp.screenshot("seo-title-only-360");
  passed("Keyboard research, accepted brief, fixture generation, edited-title acceptance and tag discard preserve every other saved field after refresh at 360px and desktop");

  providerFixture.setMode("unsupported"); await cdp.navigate(seoPath); await visible("Request copy proposal");
  await cdp.enter('[data-testid="seo-generate-form"] button[type="submit"]', "Generate deliberate unsupported frame and invalid tag fixture"); await visible("Review proposed listing copy");
  await cdp.choose('[data-testid="seo-proposal-form"] select[name="decision-title"]', "accept", "Review the flagged title");
  await cdp.choose('[data-testid="seo-proposal-form"] select[name="decision-tags"]', "accept", "Review the invalid tag");
  await cdp.enter('[data-testid="seo-proposal-form"] button[type="button"]', "Validate the unsupported proposal");
  await visible("20-character limit"); await visible("frame");
  assert.ok(await cdp.run(() => document.querySelector('[data-testid="seo-proposal-form"] button[type="submit"]').disabled));
  await cdp.fill('[data-testid="seo-proposal-form"] input[name="title"]', "Kingfisher botanical print supplied unframed", "Correct unsupported frame wording");
  await cdp.fill('[data-testid="seo-proposal-form"] textarea[name="tags"]', "kingfisher print\nbird art", "Correct the channel-invalid tag");
  await cdp.enter('[data-testid="seo-proposal-form"] button[type="button"]', "Recheck the corrected proposal");
  await until(() => cdp.run(() => Boolean(document.querySelector('[data-testid="seo-proposal-form"] button[type="submit"]:not(:disabled)'))), "Corrected copy passes known-claim and channel checks");
  assert.equal((await json(fixture.owner, library)).listing.title, SEO_FIXTURE_EDITED_TITLE);
  passed("Unsupported frame inclusion and an invalid channel tag block application; corrected wording and tags are revalidated without changing the draft");

  providerFixture.setMode("timeout"); await cdp.navigate(seoPath); await visible("Request copy proposal");
  await cdp.enter('[data-testid="seo-generate-form"] button[type="submit"]', "Exercise a fixture provider timeout"); await visible("Retry copy proposal");
  assert.equal((await json(fixture.owner, library)).listing.title, SEO_FIXTURE_EDITED_TITLE);
  providerFixture.setMode("valid"); await cdp.enter('[data-testid="seo-retry-form"] button[type="submit"]', "Retry a failed provider proposal"); await visible("Reviewing local copy");
  assert.equal((await json(fixture.owner, library)).listing.title, SEO_FIXTURE_EDITED_TITLE);
  await api(fixture.stranger, seo, "GET", undefined, 403);
  passed("Provider timeout and retry preserve saved copy, and another workspace cannot open the SEO record");
  assert.equal(externalRequests, 0); assert.equal(fixture.externalRequests(), 0); assert.equal(report.blockedExternalRequests, 0); assert.deepEqual(report.browserErrors, []);
  report.ok = true; report.summary = { editedTitleAccepted: true, proposedTagsDiscarded: true, otherDraftFieldsPreserved: true, sourceMetricsRemainUnknown: true, unsupportedFrameClaimShown: true, invalidChannelTagShown: true, correctionsRevalidated: true, timeoutAndRetryPreserveDraft: true, provider: "Loopback Responses fixture", providerRequests: providerFixture.calls(), marketplaceWrites: 0, crossWorkspaceReadDenied: true, viewportWidths: [360, 1280], externalProviderRequests: 0 };
} catch (error) {
  report.ok = false; report.failedStage = currentStage; report.errorType = error instanceof Error ? error.name : "UnknownError"; report.error = "SEO review browser journey did not complete; private exception details omitted."; process.exitCode = 1;
  if (cdp) await cdp.screenshot("seo-review-browser-failure").catch(() => {});
} finally {
  await cleanup(); assert.equal(dirname(await realpath(artifacts)), await realpath(tmpdir())); assert.ok(basename(artifacts).startsWith("doodlefleet-seo-review-browser-"));
  report.runtimeCleaned = true; await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  const next = JSON.parse(await readFile(join(root, "node_modules/next/package.json"), "utf8")).version;
  const safe = { generatedAt: new Date().toISOString(), environment: { node: process.version, next, platform: process.platform, architecture: process.arch, application: "Production next start with disposable PostgreSQL and external-network fences", browser: "Headless Chrome, fixture owner" }, ok: report.ok, checks: report.checks, focus: report.focus, accessibility: report.accessibility, viewports: report.viewports, browserMutationRequests: report.requests.length, browserErrors: report.browserErrors, blockedExternalRequests: report.blockedExternalRequests, summary: report.summary ?? null, ...(report.ok ? {} : { failedStage: report.failedStage, error: report.error }), runtimeCleaned: report.runtimeCleaned, manualChecks: report.manualChecks, screenshots: report.screenshots.map((file) => basename(file)) };
  await mkdir(join(root, "docs/verification"), { recursive: true }); await writeFile(join(root, "docs/verification/pp047-browser-results.json"), JSON.stringify(safe, null, 2) + "\n");
  console.log("SEO_REVIEW_BROWSER_REPORT " + join(artifacts, "report.json"));
}
