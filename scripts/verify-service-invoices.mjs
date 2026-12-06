import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
if (args.length > 1 || args.some((arg) => arg !== "--smoke")) throw new Error("Usage: node --conditions=react-server --import tsx scripts/verify-service-invoices.mjs [--smoke]");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-invoice-browser-"));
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
  async profile(identity) {
    const context = await this.send("Target.createBrowserContext", {}, null), target = await this.send("Target.createTarget", { url: "about:blank", browserContextId: context.browserContextId }, null), attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null);
    this.sessionId = attached.sessionId;
    for (const method of ["Runtime.enable", "Page.enable", "Network.enable", "Accessibility.enable"]) await this.send(method);
    await this.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/*", requestStage: "Request" }] });
    await this.send("Network.setCookies", { cookies: identity.cookie.split(";").map((part) => { const value = part.trim(), split = value.indexOf("="); return { name: value.slice(0, split), value: value.slice(split + 1), url: baseURL, path: "/", secure: false, httpOnly: true, sameSite: "Lax" }; }) });
    return attached.sessionId;
  }
  async viewport(width) { await this.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); }
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered invoice route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  async reload() { await this.run(() => { window.__invoiceReloadMarker = true; }); await this.press("r", 2); await until(() => this.run(() => window.__invoiceReloadMarker === undefined && document.readyState === "complete"), "Full keyboard refresh"); }
  async observe() { await this.run(() => { window.__invoiceAnnouncements = { saving: false, status: false, alert: false }; const observer = new MutationObserver(() => { for (const element of document.querySelectorAll('[role="status"],[role="alert"]')) { const content = element.textContent.trim(); if (element.getAttribute("role") === "status" && content) window.__invoiceAnnouncements.status = true; if (content === "Saving changes...") window.__invoiceAnnouncements.saving = true; if (element.getAttribute("role") === "alert" && content) window.__invoiceAnnouncements.alert = true; } }); observer.observe(document.body, { subtree: true, childList: true, characterData: true }); }); }
  async announcements(stage) { const state = await this.run(() => window.__invoiceAnnouncements); report.announcements.push({ stage, ...state }); return state; }
  async accessible(selector, name) { const document = await this.send("DOM.getDocument"), selected = await this.send("DOM.querySelector", { nodeId: document.root.nodeId, selector }); const described = await this.send("DOM.describeNode", { nodeId: selected.nodeId }); const tree = await this.send("Accessibility.getPartialAXTree", { backendNodeId: described.node.backendNodeId, fetchRelatives: false }); const node = tree.nodes.find((entry) => entry.backendDOMNodeId === described.node.backendNodeId); assert.ok(node && !node.ignored && node.name.value.includes(name), "Accessible control label: " + name); report.accessibility.push({ name, role: node.role.value, required: node.properties?.find((entry) => entry.name === "required")?.value.value ?? false }); }
  async screenshot(name) { const output = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); const file = join(artifacts, name + ".png"); await writeFile(file, Buffer.from(output.data, "base64")); report.screenshots.push(file); }
  async noOverflow(stage) { const state = await this.run(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth })); report.viewports.push({ stage, ...state }); assert.ok(state.document <= state.width && state.body <= state.width, "No horizontal overflow: " + stage); }
}

async function api(actor, suffix, method = "GET", body, expected = 200) { const response = await fetch(baseURL + "/api/service-invoices" + suffix, { method, headers: { cookie: actor.cookie, ...(method === "GET" ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); assert.equal(response.status, expected, "Expected invoice API outcome (private body omitted)"); return response.json(); }
async function visible(content) { await until(() => cdp.run((content) => [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.textContent.includes(content)), content), "Expected invoice page content"); }
async function inspectWidths(stage) { for (const width of [360, 1280]) { await cdp.viewport(width); await cdp.noOverflow(stage + "-" + width); } }
async function settle(base) { await until(async () => { const value = await api(fixture.coordinator, base); return value.invoice.status === "issued" && value; }, "Issued invoice persisted"); }
async function cleanup() {
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(2000)]).catch(() => {}); cdp.socket.close(); cdp = null; }
  await stop(browserProcess); await stop(nextProcess); browserProcess = null; nextProcess = null;
  await fixture?.close(); fixture = null; globalThis.fetch = originalFetch;
  if (profile) { const actual = await realpath(profile).catch(() => null); if (actual) { assert.equal(relative(await realpath(artifacts), actual), basename(profile)); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } profile = null; }
}

try {
  const appPort = await port(); baseURL = `http://127.0.0.1:${appPort}`;
  const { createServiceInvoiceFixtureBase } = await import("../tests/helpers/service-invoice-fixtures.ts");
  fixture = await createServiceInvoiceFixtureBase(baseURL);
  globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!["localhost", "127.0.0.1"].includes(url.hostname)) { externalRequests++; throw new Error("External calls are disabled in the invoice browser fixture."); } return originalFetch(input, init); };
  const preload = join(artifacts, "private-network.mjs");
  await writeFile(preload, `import http from 'node:http';import https from 'node:https';import {syncBuiltinESMExports} from 'node:module';for(const mod of[http,https])for(const key of['request','get']){const original=mod[key];mod[key]=function(...args){const first=args[0];let host;if(typeof first==='string'||first instanceof URL)host=new URL(first).hostname;else host=String(first?.hostname??first?.host??'localhost').split(':')[0];if(!['localhost','127.0.0.1'].includes(host))throw new Error('Live external calls disabled');return original.apply(this,args);};}syncBuiltinESMExports();const original=globalThis.fetch;globalThis.fetch=function(input,init){const url=new URL(input instanceof Request?input.url:String(input));if(!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Live external calls disabled');return original(input,init);};`);
  nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, DATABASE_URL: fixture.database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: fixture.secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", PILOT_LIVE_EVIDENCE_ENABLED: "false" } });
  await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production application exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "Production application start", 45_000);
  const eid = fixture.main.id, service = "/" + eid, work = [];
  for (const input of [{ kind: "service", title: "Browser fixture monthly package delivered", reference: "BROWSER-PACKAGE", completedDate: "2026-12-03", quantity: 1 }, ...fixture.revisions.map((task, index) => ({ kind: "revision", title: task.title, reference: "BROWSER-REVISION-" + (index + 1), completedDate: "2026-12-03", listingId: fixture.listing.id, taskId: task.id, quantity: 1 }))]) { const result = await api(fixture.coordinator, service + "/work", "POST", { ...input, requestKey: randomUUID() }); work.push(result.work.find((record) => record.reference === input.reference)); }
  let invoice = await api(fixture.coordinator, service, "POST", { source: "peppypress", reference: "PP040-BROWSER-001", issueDate: "2026-12-03", periodStart: "2026-12-01", periodEnd: "2026-12-31", currency: "GBP", requestKey: randomUUID() });
  const invoiceBase = `${service}/${invoice.invoice.id}`, path = `/work/service-invoices${invoiceBase}`;
  invoice = await api(fixture.coordinator, invoiceBase, "PATCH", { expectedRevision: invoice.invoice.revision, lines: work.map((record, index) => ({ workId: record.id, kind: index ? "revision" : "recurring_fee", quantity: 1, unitRateMinor: index ? 1500 : 6000 })), requestKey: randomUUID() });
  assert.equal(invoice.balance.totalMinor, 7500);
  await api(fixture.coordinator, invoiceBase + "/issue", "POST", { fingerprint: invoice.fingerprint, confirmed: true, requestKey: randomUUID() }, 409);
  invoice = await api(fixture.coordinator, invoiceBase + "/request-approval", "POST", { fingerprint: invoice.fingerprint, note: "Approve one additional completed revision at GBP15 beyond the two included revisions.", requestKey: randomUUID() });

  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable); const browserPort = await port();
  profile = join(artifacts, "profile"); await mkdir(profile);
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); } catch { return false; } }, "Fixture Chrome start");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const coordinator = await cdp.profile(fixture.coordinator), merchant = await cdp.profile(fixture.merchant);
  cdp.sessionId = coordinator; await cdp.viewport(360); await cdp.navigate(path); await visible("merchant must approve");
  assert.ok(await cdp.run(() => !document.querySelector("#issue-invoice-title") && document.querySelector("#invoice-lines").textContent.includes("2 revisions allowed")));
  await inspectWidths("coordinator-pending"); passed("Coordinator sees GBP75 draft, two included revisions and blocked issue at both viewports");
  await cdp.viewport(360); await cdp.enter('button[aria-label="Open seller menu"]', "Open seller invoice navigation");
  await until(() => cdp.run(() => Boolean(document.querySelector('[role="dialog"]')?.getBoundingClientRect().height)), "Mobile seller menu opened");
  await cdp.press("Escape");
  await until(() => cdp.run(() => document.activeElement?.getAttribute("aria-label") === "Open seller menu"), "Menu focus returned to trigger");
  await cdp.press("Enter"); await until(() => cdp.run(() => Boolean(document.querySelector('[role="dialog"]')?.getBoundingClientRect().height)), "Mobile seller menu reopened");
  await cdp.enter('[aria-label="Seller mobile navigation"] a[href^="/work/service-invoices"]', "Service invoices seller destination");
  await until(() => cdp.run(() => document.querySelector("main h1")?.textContent === "Service invoices"), "Seller service invoice queue");
  await cdp.enter(`main a[href="${path}"]`, "Open saved invoice from seller queue"); await visible("merchant must approve");
  passed("Mobile seller navigation reaches the saved invoice and Escape restores menu trigger focus");
  cdp.sessionId = merchant; await cdp.viewport(360); await cdp.navigate(path); await visible("Your decision as the named merchant");
  assert.ok(await cdp.run(() => document.querySelectorAll("main form").length === 1 && document.querySelector('main form select[name="decision"]') && !document.querySelector('main form input[name="amount"]')));
  await inspectWidths("merchant-pending"); await cdp.viewport(360); await cdp.observe();
  await cdp.accessible('#charge-approvals form textarea[name="evidence"]', "Decision evidence or correction reason");
  await cdp.fill('#charge-approvals form textarea[name="evidence"]', "Fixture merchant authorises exactly one extra revision at GBP15.", "Merchant decision evidence");
  await cdp.enter('#charge-approvals form button[type="submit"]', "Record exact merchant authorisation");
  await until(async () => (await api(fixture.merchant, invoiceBase)).approvals.some((entry) => entry.isCurrent && entry.status === "approved"), "Merchant approval persisted");
  await until(() => cdp.run(() => window.__invoiceAnnouncements?.saving && window.__invoiceAnnouncements?.status), "Merchant save announcement");
  const approvedAnnouncements = await cdp.announcements("merchant approval"); assert.ok(approvedAnnouncements.saving && approvedAnnouncements.status);
  await cdp.reload(); await visible("Authorised"); assert.equal(await cdp.run(() => document.querySelectorAll("main form").length), 0);
  await cdp.screenshot("merchant-approved-360"); passed("Keyboard merchant authorisation announces progress, survives refresh and grants no edit/payment controls");

  cdp.sessionId = coordinator; await cdp.viewport(1280); await cdp.reload(); await visible("Issue the reviewed invoice"); await cdp.observe();
  await cdp.target('section:has(#issue-invoice-title) input[name="confirmed"]', "Confirm exact issue details"); await cdp.press("Space");
  await cdp.enter('section:has(#issue-invoice-title) button[type="submit"]', "Issue invoice"); await settle(invoiceBase); await visible("Issued invoice");
  await inspectWidths("coordinator-issued"); passed("Coordinator issues the exact GBP75 invoice by keyboard after authorisation");
  const movement = 'section:has(#movements-title) form';
  await until(() => cdp.run((selector) => Boolean(document.querySelector(selector)), movement), "Issued settlement form available");
  await cdp.viewport(360); await cdp.observe(); await cdp.choose(`${movement} select[name="kind"]`, "credit", "Select recorded credit");
  await cdp.accessible(`${movement} input[name="amount"]`, "Amount in GBP");
  await cdp.fill(`${movement} input[name="amount"]`, "1000.00", "Credit amount validation");
  // Date controls use keyboard segment entry; type through CDP key events rather than assigning DOM values.
  await cdp.target(`${movement} input[name="occurredDate"]`, "Credit transaction date"); await cdp.press("Home");
  const nativeDateOrder = await cdp.run(() => new Intl.DateTimeFormat(navigator.language).formatToParts(new Date("2026-12-03T12:00:00Z")).filter((part) => ["month", "day", "year"].includes(part.type)).map((part) => part.type));
  for (const part of nativeDateOrder) { for (const digit of ({ month: "12", day: "03", year: "2026" })[part]) await cdp.press(digit); }
  assert.equal(await cdp.run((selector) => document.querySelector(selector).value, `${movement} input[name="occurredDate"]`), "2026-12-03", "Native date segments entered through the keyboard");
  await cdp.fill(`${movement} input[name="reference"]`, "BROWSER-CREDIT-10", "Stable credit reference");
  await cdp.fill(`${movement} textarea[name="evidence"]`, "Recorded fixture credit, no money moved.", "Credit evidence");
  await cdp.enter(`${movement} button[type="submit"]`, "Show excessive credit validation");
  await until(() => cdp.run(() => [...document.querySelectorAll('[role="alert"]')].some((entry) => entry.textContent.trim())), "Announced excessive-credit validation");
  assert.ok((await cdp.announcements("credit validation")).alert);
  await cdp.fill(`${movement} input[name="amount"]`, "10.00", "Correct credit amount");
  await cdp.enter(`${movement} button[type="submit"]`, "Record GBP10 credit");
  await until(async () => (await api(fixture.coordinator, invoiceBase)).balance.creditedMinor === 1000, "Credit persisted");
  await until(() => cdp.run((selector) => !document.querySelector(selector + " fieldset")?.disabled, movement), "Settlement form ready after credit");
  await cdp.viewport(1280); await cdp.choose(`${movement} select[name="kind"]`, "payment", "Select recorded payment");
  await cdp.fill(`${movement} input[name="amount"]`, "40.00", "Recorded payment amount");
  await cdp.fill(`${movement} input[name="reference"]`, "BROWSER-PAYMENT-40", "Stable payment reference");
  await cdp.fill(`${movement} textarea[name="evidence"]`, "Recorded fixture payment, no payment initiated.", "Payment evidence");
  await cdp.enter(`${movement} button[type="submit"]`, "Record GBP40 payment");
  await until(async () => (await api(fixture.coordinator, invoiceBase)).balance.outstandingMinor === 2500, "GBP25 balance persisted");
  await cdp.reload(); await visible("£25.00"); await inspectWidths("coordinator-balance"); await cdp.screenshot("coordinator-balance-1280");
  passed("Keyboard correction and recorded GBP10 credit plus GBP40 payment leave GBP25 after refresh");

  cdp.sessionId = merchant; await cdp.reload(); await visible("£25.00"); await inspectWidths("merchant-balance");
  assert.equal(await cdp.run(() => document.querySelectorAll("main form").length), 0);
  await cdp.viewport(360); await cdp.enter('main a[href^="/work/service-invoices/"][href$="#work-' + work[3].id + '"]', "Trace extra charge to delivered work");
  await until(() => cdp.run((id) => location.hash === "#work-" + id && document.activeElement?.id === "work-" + id, work[3].id), "Exact delivered-work focus");
  await cdp.noOverflow("merchant-source-work-360"); passed("Merchant traces the authorised extra to its exact delivered work with keyboard focus");
  const summary = await api(fixture.merchant, invoiceBase); assert.deepEqual(summary.balance, { totalMinor: 7500, paidMinor: 4000, creditedMinor: 1000, outstandingMinor: 2500 });
  const credit = summary.movements.find((entry) => entry.kind === "credit"); assert.ok(credit);
  await cdp.send("Page.navigate", { url: baseURL + path + "#movement-" + credit.id });
  await until(() => cdp.run((id) => document.activeElement?.id === "movement-" + id, credit.id), "Exact retained settlement focus");
  await cdp.noOverflow("merchant-settlement-link-360"); passed("The retained credit deep link focuses the exact settlement after streamed page load");
  assert.equal(summary.movements.length, 2); assert.equal(externalRequests, 0); assert.equal(fixture.providerCalls(), 0); assert.equal(report.blockedExternalRequests, 0); assert.deepEqual(report.browserErrors, []);
  report.ok = true; report.summary = { currency: "GBP", totalMinor: 7500, includedRevisions: 2, extraMinor: 1500, paidMinor: 4000, creditedMinor: 1000, outstandingMinor: 2500, isolatedProfiles: 2, viewportWidths: [360, 1280], externalProviderRequests: 0 };
} catch (error) {
  report.ok = false; report.failedStage = currentStage; report.errorType = error instanceof Error ? error.name : "UnknownError"; report.error = "Service invoice browser journey did not complete; private exception details omitted."; process.exitCode = 1;
  if (cdp) {
    if (currentStage === "Exact delivered-work focus") report.sourceFocusDiagnostic = await cdp.run(() => ({ path: location.pathname, hash: location.hash, activeId: document.activeElement?.id ?? null, activeTag: document.activeElement?.tagName ?? null, targetExists: Boolean(location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)))), scrollY })).catch(() => ({ unavailable: true }));
    await cdp.screenshot("invoice-browser-failure").catch(() => {});
  }
} finally {
  await cleanup(); assert.equal(dirname(await realpath(artifacts)), await realpath(tmpdir())); assert.ok(basename(artifacts).startsWith("doodlefleet-invoice-browser-"));
  report.runtimeCleaned = true; await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  const next = JSON.parse(await readFile(join(root, "node_modules/next/package.json"), "utf8")).version;
  const safe = { generatedAt: new Date().toISOString(), environment: { node: process.version, next, platform: process.platform, architecture: process.arch, application: "Production next start with disposable PostgreSQL; local external-network fences", browser: "Headless Chrome with isolated coordinator and merchant contexts" }, ok: report.ok, checks: report.checks, focus: report.focus, accessibility: report.accessibility, viewports: report.viewports, announcements: report.announcements, browserMutationRequests: report.requests.length, browserErrors: report.browserErrors, blockedExternalRequests: report.blockedExternalRequests, summary: report.summary ?? null, ...(report.ok ? {} : { failedStage: report.failedStage, error: report.error }), runtimeCleaned: report.runtimeCleaned, manualChecks: report.manualChecks, screenshots: report.screenshots.map((file) => basename(file)) };
  await writeFile(join(root, "docs/verification/pp040-browser-results.json"), JSON.stringify(safe, null, 2) + "\n");
  console.log("SERVICE_INVOICE_BROWSER_REPORT " + join(artifacts, "report.json"));
}
