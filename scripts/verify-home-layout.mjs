import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createTestDatabase } from "../tests/helpers/database.ts";
import { homeLayoutFixtures } from "../tests/helpers/home-layout-fixtures.ts";

// Uses an existing production build, isolated PostgreSQL and an isolated Chrome profile.
// Run after npm run build; --baseline records the previous build without layout assertions.
const baseline = process.argv.includes("--baseline");
if (process.argv.slice(2).some((argument) => argument !== "--baseline")) throw new Error("Usage: node --conditions=react-server --import tsx scripts/verify-home-layout.mjs [--baseline]");
const output = resolve("docs/verification/home-layout");
await mkdir(output, { recursive: true });
await access(resolve(".next/BUILD_ID"));
const scratch = await mkdtemp(join(tmpdir(), "doodlefleet-home-layout-"));
const report = { mode: baseline ? "baseline" : "acceptance", checks: [], geometry: [], screenshots: [], browserErrors: [], externalRequests: [], manualChecks: ["Screen-reader spoken reading order and announcements", "Forced colours and browser zoom"] };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let database, server, chrome, cdp, stage = "isolated fixture", baseURL;
async function port() { const socket = createServer(); await new Promise((resolve, reject) => { socket.once("error", reject); socket.listen(0, "127.0.0.1", resolve); }); const value = socket.address().port; await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve())); return value; }
async function until(check, name, timeout = 30000) { stage = name; const end = Date.now() + timeout; while (Date.now() < end) { const value = await check(); if (value) return value; await sleep(80); } throw new Error("Timed out: " + name); }
function pass(name, detail = {}) { report.checks.push({ name, ...detail }); console.log("PASS " + name); }
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return true;
  child.kill(); await Promise.race([once(child, "exit"), sleep(5000)]);
  if (child.exitCode === null && child.signalCode === null && process.platform === "win32") {
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    await Promise.race([once(killer, "exit"), sleep(5000)]);
    await Promise.race([once(child, "exit"), sleep(1000)]);
  }
  return child.exitCode !== null || child.signalCode !== null;
}
class CDP {
  constructor(socket) {
    this.socket = socket; this.next = 0; this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === "Fetch.requestPaused") {
        const url = new URL(message.params.request.url);
        if (!["localhost", "127.0.0.1"].includes(url.hostname)) { report.externalRequests.push(url.origin + url.pathname); void this.send("Fetch.failRequest", { requestId: message.params.requestId, errorReason: "BlockedByClient" }, message.sessionId).catch(() => {}); }
        else void this.send("Fetch.continueRequest", { requestId: message.params.requestId }, message.sessionId).catch(() => {});
      }
      if (message.id) { const request = this.pending.get(message.id); if (!request) return; clearTimeout(request.timer); this.pending.delete(message.id); if (message.error) request.reject(new Error(message.error.message)); else request.resolve(message.result); }
      if (message.method === "Runtime.exceptionThrown" || message.method === "Runtime.consoleAPICalled" && message.params.type === "error") report.browserErrors.push("Browser error (private details omitted)");
    });
    socket.addEventListener("close", () => { for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error("CDP closed")); } this.pending.clear(); });
  }
  send(method, params = {}, sessionId = this.sessionId) { return new Promise((resolve, reject) => { const id = ++this.next; const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 15000); this.pending.set(id, { resolve, reject, timer }); this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
  async evaluate(expression) { const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error("Browser evaluation failed"); return result.result.value; }
  run(fn, ...args) { return this.evaluate("(" + fn.toString() + ")(..." + JSON.stringify(args) + ")"); }
  async viewport(width) { await this.send("Emulation.setDeviceMetricsOverride", { width, height: 1100, deviceScaleFactor: 1, mobile: false }); await this.run(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))); }
  async navigate(path) { await this.run(() => { window.__homeNavigation = true; }); await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => window.__homeNavigation === undefined && document.readyState === "complete" && location.pathname === path && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.querySelector("h1")?.getBoundingClientRect().height > 0), path), "rendered " + path); await this.run(() => document.fonts.ready); await this.run(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))); }
  async identity(identity) { await this.send("Network.clearBrowserCookies"); await this.send("Network.setCookies", { cookies: identity.cookie.split("; ").map((part) => { const at = part.indexOf("="); return { name: part.slice(0, at), value: part.slice(at + 1), url: baseURL, httpOnly: true, sameSite: "Lax", secure: false }; }) }); }
  async press(key) { const code = key === "Tab" ? 9 : 13; await this.send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}) }); await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code }); await sleep(30); }
  async screenshot(name) { await this.run(() => scrollTo(0, 0)); const metrics = await this.send("Page.getLayoutMetrics"); const size = metrics.cssContentSize, width = await this.run(() => innerWidth); const shot = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: size.height, scale: 1 } }); const file = join(output, name + ".png"); await writeFile(file, Buffer.from(shot.data, "base64")); report.screenshots.push("docs/verification/home-layout/" + name + ".png"); }
}
async function geometry(name) {
  const result = await cdp.run(() => {
    const rect = (selector) => { const e = document.querySelector(selector); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const main = document.querySelector("main"), progress = document.querySelector("#your-listings"), create = document.querySelector("#create-draft"), title = create?.querySelector('input[name="title"]'), submit = create?.querySelector('button[type="submit"]');
    const control = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, scrollWidth: e.scrollWidth, clientWidth: e.clientWidth }; };
    return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, sidebar: rect("[data-seller-sidebar]"), main: rect("main"), heading: rect("main h1"), progress: rect("#your-listings"), create: rect("#create-draft"), attention: rect('[aria-labelledby="attention-heading"]'), milestone: rect('[aria-labelledby="milestone-heading"]'), shops: rect('[aria-labelledby="shops-heading"]'), summary: rect('[aria-labelledby="summary-heading"]'), mainMarginLeft: getComputedStyle(main).marginLeft, mainMaxWidth: getComputedStyle(main).maxWidth, title: control(title), submit: control(submit), forms: document.querySelectorAll('#create-draft form').length, gridColumns: create || progress ? getComputedStyle((create ?? progress).parentElement).gridTemplateColumns : null, progressBeforeCreate: progress && create ? Boolean(progress.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING) : null, titleWrap: progress ? [...progress.querySelectorAll('h3')].every((e) => e.scrollWidth <= e.clientWidth) : null };
  });
  report.geometry.push({ name, ...result }); return result;
}
function controlsFit(g) { assert.ok(g.title && g.submit && g.create); for (const control of [g.title, g.submit]) { assert.ok(control.left >= g.create.left && control.right <= g.create.right, "Form control fits its card"); assert.ok(control.scrollWidth <= control.clientWidth, "Form control text is not clipped"); } assert.equal(g.forms, 1); }
async function captureReturning(width) {
  stage = "returning Home geometry at " + width;
  await cdp.viewport(width); await cdp.run(() => scrollTo(0, 0));
  const g = await geometry((baseline ? "baseline-" : "") + "returning-" + width);
  if (!baseline) {
    assert.ok(g.documentWidth <= width, "Home has no horizontal overflow"); controlsFit(g); assert.equal(g.titleWrap, true); assert.equal(g.progressBeforeCreate, true);
    assert.ok(g.attention.bottom <= Math.min(g.progress.top, g.create.top));
    for (const section of [g.milestone, g.shops, g.summary]) assert.ok(section.top >= Math.max(g.progress.bottom, g.create.bottom));
    if (width >= 1280) { const gap = g.heading.left - g.sidebar.right; assert.ok(gap >= 24 && gap <= 32, "Heading is 24–32px from sidebar"); assert.equal(g.progress.left, g.heading.left); assert.ok(Math.abs(g.progress.top - g.create.top) <= 1); const ratio = g.progress.width / g.create.width; assert.ok(ratio >= 1.45 && ratio <= 1.55, "Cards have a 3:2 width ratio"); }
    else { assert.ok(g.progress.bottom <= g.create.top, "Mobile cards stack in reading order"); }
    pass("Returning Home layout at " + width + " CSS pixels", { sidebarGap: width >= 1280 ? g.heading.left - g.sidebar.right : null, cardsTopAligned: Math.abs(g.progress.top - g.create.top) <= 1 });
  }
  await cdp.screenshot((baseline ? "baseline-" : "") + "returning-" + width);
}
try {
  const appPort = await port(), secret = randomBytes(48).toString("hex"); baseURL = `http://127.0.0.1:${appPort}`;
  database = await createTestDatabase(); const fixture = await homeLayoutFixtures(database, baseURL, secret);
  const preload = join(scratch, "local-network-only.mjs");
  await writeFile(preload, "const fetcher=globalThis.fetch;globalThis.fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:String(input));if(!['localhost','127.0.0.1'].includes(u.hostname))throw new Error('External fixture request blocked');return fetcher(input,init);};");
  server = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve("node_modules/next/dist/bin/next"), "start", "-p", String(appPort), "-H", "127.0.0.1"], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: secret, AUTH_TRUST_RAILWAY_PROXY: "true", RESEND_API_KEY: "fixture-disabled", RESEND_FROM_EMAIL: "Fixture <fixture@example.test>", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ETSY_APP_ACCESS_LEVEL: "disabled" }, windowsHide: true, stdio: "ignore" });
  await until(async () => { if (server.exitCode !== null) throw new Error("Fixture production server exited"); try { return (await fetch(baseURL + "/sign-in")).ok; } catch { return false; } }, "isolated production server", 40000);
  const chromePort = await port(), executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"; await access(executable);
  chrome = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${chromePort}`, `--user-data-dir=${join(scratch, "chrome-profile")}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
  const version = await until(async () => { try { return await (await fetch(`http://127.0.0.1:${chromePort}/json/version`)).json(); } catch { return null; } }, "isolated Chrome");
  const socket = new WebSocket(version.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); }); cdp = new CDP(socket);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" }, null); const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null); cdp.sessionId = attached.sessionId;
  for (const domain of ["Runtime", "Page", "Network", "Accessibility"]) await cdp.send(domain + ".enable");
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/*", requestStage: "Request" }] }); await cdp.viewport(1920);
  await cdp.identity(fixture.returning.identity); await cdp.navigate("/dashboard");
  if (baseline) { await captureReturning(1920); }
  else {
    await cdp.viewport(1920);
    const aligned = await geometry("left-aligned-container-1920");
    try {
      await cdp.run(() => { const main = document.querySelector("main"); main.classList.replace("mr-auto", "mx-auto"); });
      await cdp.run(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      const centered = await geometry("prior-mx-auto-container-comparison-1920");
      report.centeringComparison = { viewport: 1920, note: "Prior mx-auto/max-w-7xl container classes applied to the current fixture; card grid unchanged.", alignedSidebarGap: aligned.heading.left - aligned.sidebar.right, centeredSidebarGap: centered.heading.left - centered.sidebar.right, centeredMarginLeft: centered.mainMarginLeft };
      assert.ok(report.centeringComparison.centeredSidebarGap > report.centeringComparison.alignedSidebarGap);
      await cdp.screenshot("centered-container-comparison-1920");
    } finally {
      await cdp.run(() => { document.querySelector("main").classList.replace("mx-auto", "mr-auto"); });
    }
    pass("Rendered mx-auto comparison isolates the extra desktop centering gap", report.centeringComparison);
    await cdp.run(() => { window.__returningHomeNodes = { form: document.querySelector('#create-draft form'), input: document.querySelector('#create-draft input[name="title"]'), liveRegion: document.querySelector('#create-draft [role="status"]') }; });
    for (const width of [1280, 1920, 360]) await captureReturning(width);
    stage = "mobile keyboard reading order";
    await cdp.run(() => document.querySelector("#your-listings").focus());
    const keyboard = [];
    for (let step = 0; step < 3; step++) { await cdp.press("Tab"); keyboard.push(await cdp.run(() => ({ text: document.activeElement.textContent.trim(), name: document.activeElement.getAttribute("name"), section: document.activeElement.closest("section")?.id }))); }
    assert.equal(keyboard[0].text, "Open listing library"); assert.equal(keyboard[1].text, "Continue editing"); assert.equal(keyboard[2].name, "title"); report.keyboardOrder = keyboard; pass("Mobile keyboard order follows In progress then Create a draft");
    stage = "typed input survives resizing";
    const typed = "A title retained while resizing"; await cdp.send("Input.insertText", { text: typed });
    for (const width of [1920, 1280, 360]) {
      await cdp.viewport(width); assert.equal(await cdp.run(() => document.querySelector('#create-draft input[name="title"]').value), typed); assert.equal(await cdp.run(() => document.querySelectorAll('#create-draft form').length), 1);
      assert.equal(await cdp.run(() => document.querySelector('#create-draft form') === window.__returningHomeNodes.form && document.querySelector('#create-draft input[name="title"]') === window.__returningHomeNodes.input && document.querySelector('#create-draft [role="status"]') === window.__returningHomeNodes.liveRegion), true, "The same form, title input and live region survive resizing");
    }
    pass("One draft form preserves typed input across mobile and desktop resizing");
    await cdp.identity(fixture.shopOnly.identity); await cdp.viewport(1920); await cdp.navigate("/dashboard"); stage = "single Create a draft card"; const single = await geometry("shop-only-single-card"); assert.equal(single.progress, null); assert.ok(single.create); assert.ok(!single.gridColumns?.includes(" ")); controlsFit(single); pass("Returning seller with no drafts has one card without a companion column");
    await cdp.identity(fixture.reviewer.identity); await cdp.navigate(`/workspaces/${fixture.returning.workspace.id}`); const reviewer = await geometry("reviewer-single-card"); assert.ok(reviewer.progress); assert.equal(reviewer.create, null); assert.ok(!reviewer.gridColumns?.includes(" ")); assert.equal(await cdp.run(() => document.querySelector('#your-listings a[aria-label^="View draft:"]') !== null), true); pass("Reviewer sees In progress alone with View draft permission");
    await cdp.identity(fixture.empty.identity); await cdp.viewport(360); await cdp.navigate("/dashboard");
    const empty = await geometry("first-run-360"); assert.equal(empty.progress, null); assert.ok(empty.create.width <= 672); controlsFit(empty); assert.equal(await cdp.run(() => document.querySelector('#create-draft-heading').textContent), "Create your first listing");
    await cdp.screenshot("first-run-360"); await cdp.viewport(1920); const emptyDesktop = await geometry("first-run-1920"); assert.ok(emptyDesktop.create.width >= 500 && emptyDesktop.create.width <= 672); await cdp.screenshot("first-run-1920");
    await cdp.run(() => { window.__originalHomeForm = document.querySelector('#create-draft form'); window.__homeAnnouncements = []; new MutationObserver(() => { const text = document.querySelector('#create-draft [role="status"]')?.textContent; if (text === 'Your draft listing has been created.') window.__homeAnnouncements.push(text); }).observe(document.body, { childList: true, subtree: true, characterData: true }); document.querySelector('#create-draft input[name="title"]').focus(); });
    stage = "first-run draft validation";
    await cdp.send("Input.insertText", { text: "   " }); await cdp.press("Tab"); await cdp.press("Enter");
    await until(() => cdp.run(() => document.querySelector('#create-draft input[name="title"]')?.getAttribute('aria-invalid') === 'true' && Boolean(document.querySelector('#create-listing-error[role="alert"]'))), "first-run title validation");
    assert.equal(await cdp.run(() => document.querySelector('#create-draft input[name="title"]').getAttribute('aria-describedby')), "create-listing-error");
    pass("Home title validation remains associated with the single draft form");
    await cdp.run(() => { const input = document.querySelector('#create-draft input[name="title"]'); input.focus(); input.select(); });
    const title = "First nursery title-only draft"; await cdp.send("Input.insertText", { text: title }); await cdp.press("Tab"); assert.equal(await cdp.run(() => document.activeElement.tagName), "BUTTON"); await cdp.press("Enter");
    await until(() => cdp.run((title) => Boolean([...document.querySelectorAll('#your-listings h3')].find((element) => element.textContent === title)), title), "first saved draft under In progress");
    assert.equal(await cdp.run(() => document.querySelector('#create-draft form') === window.__originalHomeForm), true, "The same form survives first save");
    assert.ok(await cdp.run(() => window.__homeAnnouncements.includes('Your draft listing has been created.'))); assert.equal(await cdp.run(() => document.activeElement.id), "your-listings");
    const saved = await database.prisma.listing.findFirstOrThrow({ where: { workspaceId: fixture.empty.workspace.id, title } }); const editor = `/workspaces/${fixture.empty.workspace.id}/listings/${saved.id}`;
    assert.equal(await cdp.run(() => document.querySelector('#your-listings a[aria-label^="Continue editing:"]').getAttribute('href')), editor);
    await cdp.screenshot("first-draft-saved-1920"); await cdp.run(() => document.querySelector('#your-listings a[aria-label^="Continue editing:"]').focus()); await cdp.press("Enter");
    await until(() => cdp.run((path, title) => { const main = [...document.querySelectorAll('main')].find((main) => main.getBoundingClientRect().height > 0); return location.pathname === path && main?.querySelector('h1')?.textContent === title && main.querySelector('#listing-title')?.value === title; }, editor, title), "correct saved draft editor");
    await cdp.navigate("/dashboard"); await cdp.run(() => { window.__homeReloadMarker = true; }); await cdp.send("Page.reload", { ignoreCache: true }); await until(() => cdp.run((title) => { const main = [...document.querySelectorAll('main')].find((main) => main.getBoundingClientRect().height > 0); return window.__homeReloadMarker === undefined && document.readyState === 'complete' && [...(main?.querySelectorAll('#your-listings h3') ?? [])].some((element) => element.textContent === title); }, title), "saved draft after full refresh");
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: fixture.empty.workspace.id } }), 1); pass("Empty seller creates one title-only draft, receives success, opens correct editor and retains it after refresh");
    assert.equal(report.browserErrors.length, 0); assert.equal(report.externalRequests.length, 0); pass("No browser errors or external provider requests");
  }
  report.ok = true;
} catch (error) {
  report.ok = false; report.failedStage = stage; report.error = error instanceof assert.AssertionError ? error.message : "Home browser journey did not complete"; report.errorType = error instanceof Error ? error.name : "UnknownError"; process.exitCode = 1;
  if (cdp) await cdp.screenshot((baseline ? "baseline-" : "") + "failure").catch(() => {});
} finally {
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(1500)]).catch(() => {}); cdp.socket.close(); }
  const cleanupErrors = [];
  const chromeStopped = await stop(chrome), serverStopped = await stop(server);
  if (!chromeStopped) cleanupErrors.push("Fixture Chrome did not confirm exit"); if (!serverStopped) cleanupErrors.push("Fixture Next server did not confirm exit");
  try { await database?.close(); } catch { cleanupErrors.push("Disposable database cleanup failed"); }
  if (chromeStopped && serverStopped) {
    try { const actual = await realpath(scratch); assert.equal(dirname(actual), await realpath(tmpdir())); assert.ok(basename(actual).startsWith("doodlefleet-home-layout-")); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); }
    catch { cleanupErrors.push("Isolated browser profile cleanup failed"); }
  }
  report.runtimeCleaned = cleanupErrors.length === 0;
  if (cleanupErrors.length) { report.cleanupErrors = cleanupErrors; report.ok = false; process.exitCode = 1; }
  const path = join(output, baseline ? "baseline-report.json" : "report.json"); await writeFile(path, JSON.stringify(report, null, 2)); console.log("HOME_LAYOUT_REPORT " + path);
}
