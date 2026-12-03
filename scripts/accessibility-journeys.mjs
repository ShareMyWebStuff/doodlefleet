import { createServer as createHttpServer } from "node:http";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile, access } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createTestDatabase } from "../tests/helpers/database.ts";
import { accessibilityFixtures } from "../tests/helpers/accessibility-fixtures.ts";

// Repeatable production-page regression; never generates Prisma or builds while
// its disposable databases are open. All actions use real keyboard input.
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--smoke") || args.length > 1) throw new Error("Usage: npm run verify:journeys -- [--smoke]");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "peppypress-accessible-journeys-"));
const report = { checks: [], screenshots: [], viewport: [], focus: [], announcements: [], accessibility: [], actionTargets: [], browserErrors: [], postRequests: [], externalRequests: [], manualChecks: ["NVDA/JAWS or VoiceOver spoken announcements and reading order", "High-contrast/forced-colours and text zoom", "Touchscreen and magnification behaviour"] };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let cdp, publicBaseURL = "", database, nextProcess, browserProcess, assetServer, profile, currentStep = "Preparing isolated fixture";
async function port() { const server = createServer(); await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }); const value = server.address().port; await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); return value; }
async function until(check, label, ms = 30_000) { currentStep = label; const deadline = Date.now() + ms; while (Date.now() < deadline) { const value = await check(); if (value) return value; await sleep(80); } throw new Error("Timed out: " + label); }
function passed(name, detail = {}) { report.checks.push({ name, ...detail }); console.log("PASS " + name); }
function redactPath(value) { return new URL(value, "http://fixture.invalid").pathname; }
async function stop(child) { if (!child || child.exitCode !== null) return; child.kill(); await Promise.race([once(child, "exit"), sleep(5000)]); }

class CDP {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if(message.method==="Fetch.requestPaused"){const url=new URL(message.params.request.url);if(!["localhost","127.0.0.1"].includes(url.hostname)){report.externalRequests.push(url.origin+url.pathname);void this.send("Fetch.failRequest",{requestId:message.params.requestId,errorReason:"BlockedByClient"},message.sessionId).catch(()=>{});}else void this.send("Fetch.continueRequest",{requestId:message.params.requestId},message.sessionId).catch(()=>{});return;}
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message)); else pending.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") {
        report.browserErrors.push("Browser runtime exception (private details omitted)");
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        report.browserErrors.push("Browser console error (private details omitted)");
      }
      if (message.method === "Network.requestWillBeSent" && message.params.request.method === "POST" && message.params.request.url.startsWith(publicBaseURL)) {
        const path = new URL(message.params.request.url).pathname; if (/\/api\/workspaces\/[^/]+\/etsy-imports$/u.test(path)) { try { const body = JSON.parse(message.params.request.postData ?? '{}'); (report.importSubmitKeys ??= []).push(body.requestKey); } catch {} }
        report.postRequests.push({ method: "POST", path: redactPath(message.params.request.url) });
      }
    });
    socket.addEventListener("close", () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("CDP connection closed during " + pending.method));
      }
      this.pending.clear();
    });
  }
  send(method, params = {}, sessionId = this.sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("CDP command timeout: " + method)); }, 15000);
      this.pending.set(id, { resolve, reject, timer, method });
      report.lastCommand = method;
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error("Browser evaluation failed: " + result.exceptionDetails.text);
    return result.result.value;
  }
  run(fn, ...args) { return this.evaluate("(" + fn.toString() + ")(..." + JSON.stringify(args) + ")"); }
  async viewport(width, height = 800) {
    await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  }
  async navigate(url) {
    await this.send("Page.navigate", { url });
    await until(async () => await this.run((expected) => location.href.startsWith(expected) && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), url), "navigation " + redactPath(url));
    await this.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  }
  async cookies(identity, baseURL) {
    await this.send("Network.clearBrowserCookies");
    await this.send("Network.setCookies", { cookies: identity.cookies.map((cookie) => ({ ...cookie, url: baseURL, secure: baseURL.startsWith("https:"), httpOnly: true, sameSite: "Lax" })) });
  }
  async waitHome(path, workspaceName) {
    await until(() => this.run((expected, name) => {
      const main = [...document.querySelectorAll("main")].find((element) => element.getBoundingClientRect().height > 0);
      const active = main && [...main.querySelectorAll("p")].find((element) => element.textContent.trim().startsWith("Active workspace:"));
      return location.pathname === expected && main?.querySelector("h1")?.textContent.trim() === "Home" && active?.textContent.includes(name);
    }, path, workspaceName), "rendered Home for " + workspaceName);
  }
  async press(key, modifiers = 0) {
    const keys = { Tab: ["Tab", 9], Enter: ["Enter", 13], Escape: ["Escape", 27], Backspace: ["Backspace", 8], Home: ["Home", 36], End: ["End", 35], ArrowDown: ["ArrowDown", 40], ArrowUp: ["ArrowUp", 38], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39] };
    const [code, number] = keys[key] ?? [/^[a-z]$/u.test(key) ? `Key${key.toUpperCase()}` : key, key.toUpperCase().charCodeAt(0)];
    await this.send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number, modifiers });
    await sleep(45);
  }
  active() {
    return this.run(() => {
      const e = document.activeElement;
      return { tag: e?.tagName, id: e?.id, name: e?.getAttribute("name"), label: e?.getAttribute("aria-label"), text: e?.textContent?.trim(), href: e?.getAttribute("href") };
    });
  }
  async tabTo(predicate, label, max = 70) {
    for (let i = 0; i < max; i++) {
      await this.press("Tab");
      const active = await this.active();
      if (predicate(active)) return active;
    }
    throw new Error("Keyboard could not reach " + label);
  }
  async type(value) { await this.send("Input.insertText", { text: value }); }
  async screenshot(name) {
    const shot = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const path = join(artifacts, name + ".png");
    await writeFile(path, Buffer.from(shot.data, "base64"));
    report.screenshots.push(path);
  }
  async noOverflow(name) {
    const size = await this.run(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    report.viewport.push({ name, ...size });
    assert.ok(size.document <= size.width && size.body <= size.width, name + " overflows horizontally: " + JSON.stringify(size));
    passed(name + " has no horizontal overflow", size);
  }
}

async function target(selector, label, maximum = 240) {
  currentStep = label;
  for (let step = 0; step < maximum; step++) {
    const found = await cdp.run((selector) => {
      const active = document.activeElement;
      return active?.matches(selector) && active.getBoundingClientRect().height > 0;
    }, selector);
    if (found) {
      const evidence = await cdp.run(() => {
        const control = document.activeElement, box = control.getBoundingClientRect(), style = getComputedStyle(control);
        return { tag: control.tagName, id: control.id || null, keyboardFocus: control.matches(":focus-visible"), focusIndicator: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0 || style.boxShadow !== "none", inViewport: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth };
      });
      assert.ok(evidence.keyboardFocus && evidence.focusIndicator, "Visible keyboard focus on " + label);
      assert.ok(evidence.inViewport, "Keyboard target remains within the viewport: " + label);
      report.focus.push({ step: label, ...evidence });
      return;
    }
    await cdp.press("Tab");
  }
  throw new Error("Keyboard could not reach " + label);
}
async function text(selector, value, label) { await target(selector, label); await cdp.press("a", 2); await cdp.type(value); }
async function enter(selector, label) { await target(selector, label); await cdp.press("Enter"); }
async function rendered(text) { await until(() => cdp.run((text) => [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0 && main.textContent.includes(text)), text), "visible page content"); }
async function pagePath(path) { await until(() => cdp.run((path) => location.pathname === path, path), "normal seller route"); }
async function snapshot(name, selector) {
  // Scroll through keyboard navigation only; capture the currently focused
  // form/hold. No private buyer evidence or field values are serialized.
  if (selector) await target(selector, name);
  await cdp.noOverflow(name); await cdp.screenshot(name);
}
async function currentReadiness(fixture) { return fixture.readiness.readinessService.get(fixture.owner, fixture.workspace.id, fixture.readiness.order.order.id); }
async function installAnnouncements() {
  await cdp.run(() => {
    window.__journeyAnnouncements = [];
    sessionStorage.removeItem("pp063-safe-announcements");
    const observer = new MutationObserver(() => {
      for (const element of document.querySelectorAll('[role="status"],[role="alert"]')) {
        const text = element.textContent.trim();
        // An explicit safe vocabulary; never capture arbitrary page text,
        // buyer input, errors from a provider, or file contents.
        if (["Saving changes...", "Signing in...", "Enter a listing title, or choose a source product.", "Mapping saved for this market. Current production readiness is shown above.", "Local draft saved. Open the saved preview to inspect these values."].includes(text)) {
          const next = { role: element.getAttribute("role"), text, atomic: element.getAttribute("aria-atomic"), live: element.getAttribute("aria-live") };
          if (!window.__journeyAnnouncements.some((old) => old.text === text)) {
            window.__journeyAnnouncements.push(next);
            sessionStorage.setItem("pp063-safe-announcements", JSON.stringify(window.__journeyAnnouncements));
          }
        }
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
async function announcements(width) { const records = await cdp.run(() => window.__journeyAnnouncements ?? JSON.parse(sessionStorage.getItem("pp063-safe-announcements") ?? "[]")); report.announcements.push(...records.map((entry) => ({ width, ...entry }))); return records; }
async function axControl(selector, expectedName, width) {
  const document = await cdp.send("DOM.getDocument"), selected = await cdp.send("DOM.querySelector", { nodeId: document.root.nodeId, selector });
  const described = await cdp.send("DOM.describeNode", { nodeId: selected.nodeId });
  const tree = await cdp.send("Accessibility.getPartialAXTree", { backendNodeId: described.node.backendNodeId, fetchRelatives: false });
  const node = tree.nodes.find((entry) => entry.backendDOMNodeId === described.node.backendNodeId);
  assert.ok(node && !node.ignored); assert.ok(node.name.value.includes(expectedName), "Control has its intended accessible name");
  report.accessibility.push({ width, selector, role: node.role.value, name: expectedName, properties: node.properties.filter((item) => ["required", "invalid", "live", "atomic"].includes(item.name)).map((item) => ({ name: item.name, value: item.value.value })) });
}
async function sellerDestination(label, href, width) {
  if (width === 360) {
    await enter('button[aria-label="Open seller menu"]', "Open seller menu");
    await until(() => cdp.run(() => document.querySelector('[role="dialog"]')?.getBoundingClientRect().height > 0), "seller navigation dialog");
    await until(() => cdp.run(() => document.querySelector('[role="dialog"]')?.getAnimations().every((animation) => animation.playState !== "running")), "seller menu animation settled");
    await cdp.press("Escape");
    await until(() => cdp.run(() => document.activeElement?.getAttribute("aria-label") === "Open seller menu"), "menu trigger focus return");
    assert.ok(await cdp.run(() => document.activeElement?.getAttribute("aria-label") === "Open seller menu"), "Escape returns focus to the menu trigger");
    passed("Mobile menu closes with Escape and restores its keyboard trigger");
    await cdp.press("Enter");
    await until(() => cdp.run(() => { const menu = document.querySelector('[role="dialog"]'); return menu && menu.getAnimations().every((animation) => animation.playState !== "running"); }), "seller menu reopened");
    await enter(`[aria-label="Seller mobile navigation"] a[href="${href}"]`, label);
  } else await enter(`[aria-label="Seller navigation"] a[href="${href}"]`, label);
}
async function selectByValue(selector, value, label) {
  await target(selector, label); await cdp.press("Home");
  for (let step = 0; step < 100; step++) {
    const current = await cdp.run((selector, value) => { const element = document.querySelector(selector); return { current: element.selectedIndex, desired: [...element.options].findIndex((option) => option.value === value) }; }, selector, value);
    assert.ok(current.desired >= 0, "Fixture choice exists in the normal form");
    if (current.current === current.desired) return;
    await cdp.press(current.current < current.desired ? "ArrowDown" : "ArrowUp");
  }
  throw new Error("Keyboard could not choose " + label);
}
async function refresh() {
  await cdp.run(() => { window.__journeyReloadMarker = true; });
  await cdp.press("r", 2);
  await until(() => cdp.run(() => window.__journeyReloadMarker === undefined && document.readyState === "complete"), "keyboard full page refresh");
}
async function openBrowser(width) {
  const executable = process.env.CHROME_PATH ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe";
  await access(executable); const cdpPort = await port();
  browserProcess = spawn(executable, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  const chrome = await until(async () => { try { return await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json(); } catch { return null; } }, "fixture Chrome");
  const socket = new WebSocket(chrome.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  cdp = new CDP(socket); const created = await cdp.send("Target.createTarget", { url: "about:blank" }, null), attached = await cdp.send("Target.attachToTarget", { targetId: created.targetId, flatten: true }, null);
  cdp.sessionId = attached.sessionId;
  await cdp.send("Runtime.enable"); await cdp.send("Page.enable"); await cdp.send("Network.enable"); await cdp.send("Accessibility.enable");
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/*", requestStage: "Request" }] });
  await cdp.viewport(width, 900);
}
async function cleanup() {
  if (cdp) { await Promise.race([cdp.send("Browser.close", {}, null), sleep(2000)]).catch(() => {}); cdp.socket.close(); cdp = null; }
  await stop(browserProcess); await stop(nextProcess); browserProcess = null; nextProcess = null;
  if (assetServer) { assetServer.closeAllConnections(); await new Promise((resolve) => assetServer.close(resolve)); assetServer = null; }
  await database?.close(); database = null;
  if (profile) { const actual = await realpath(profile).catch(() => null); if (actual) { assert.equal(relative(await realpath(artifacts), actual), basename(profile)); await rm(actual, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } profile = null; }
}

try {
  for (const width of [360, 1280]) {
    const appPort = await port(), assetPort = await port(), secret = randomBytes(48).toString("hex");
    publicBaseURL = `http://127.0.0.1:${appPort}`; database = await createTestDatabase();
    const fixture = await accessibilityFixtures(database, publicBaseURL, secret), wid = fixture.workspace.id, base = `/workspaces/${wid}`;
    profile = join(artifacts, `profile-${width}`); await mkdir(profile);
    assetServer = createHttpServer((request, response) => {
      const parts = new URL(request.url, "http://fixture.invalid").pathname.split("/").filter(Boolean), bucket = parts.shift(), key = parts.map(decodeURIComponent).join("/"), bytes = fixture.store.objects.get(key);
      if (request.method !== "GET" || bucket !== "fixture-journey-private" || !bytes) { response.writeHead(404, { "Content-Type": "application/xml" }); response.end("<Error><Code>NoSuchKey</Code></Error>"); return; }
      response.writeHead(200, { "Content-Type": "image/png", "Content-Length": bytes.length }); response.end(bytes);
    });
    await new Promise((resolve, reject) => { assetServer.once("error", reject); assetServer.listen(assetPort, "127.0.0.1", resolve); });
    const preload = join(artifacts, `private-network-${width}.mjs`);
    await writeFile(preload, `import http from 'node:http';import https from 'node:https';import {syncBuiltinESMExports} from 'node:module';const originalHttp=http.request;for(const mod of[http,https])for(const key of['request','get']){const original=mod[key];mod[key]=function(...args){const first=args[0];let host;if(typeof first==='string'||first instanceof URL)host=new URL(first).hostname;else host=String(first?.hostname??first?.host??'localhost').split(':')[0];if(host.endsWith('.r2.cloudflarestorage.com')){const options=typeof first==='object'&&!(first instanceof URL)?{...first}:{...new URL(first)};if(host.startsWith('fixture-journey-private.'))options.path='/fixture-journey-private'+options.path;options.hostname='127.0.0.1';options.host='127.0.0.1';options.port=${assetPort};options.protocol='http:';options.agent=false;return originalHttp.call(http,options,...args.slice(1));}if(!['localhost','127.0.0.1'].includes(host))throw new Error('Live external requests disabled');return original.apply(this,args);};}syncBuiltinESMExports();const original=globalThis.fetch;globalThis.fetch=function(input,init){let url;try{url=new URL(input instanceof Request?input.url:String(input));}catch{return original(input,init);}if(!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Live external requests disabled');return original(input,init);};`);
    nextProcess = spawn(process.execPath, ["--import", pathToFileURL(preload).href, resolve(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(appPort)], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, DATABASE_URL: database.connectionString, BETTER_AUTH_URL: publicBaseURL, BETTER_AUTH_SECRET: secret, AUTH_TRUST_RAILWAY_PROXY: "false", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", R2_ACCOUNT_ID: "a".repeat(32), R2_BUCKET_NAME: "fixture-journey-private", R2_ACCESS_KEY_ID: "fixture-access", R2_SECRET_ACCESS_KEY: "fixture-secret", PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY: fixture.readiness.supplierEncryptionKey } });
    await until(async () => { if (nextProcess.exitCode !== null) throw new Error("Production app exited"); try { return (await fetch(publicBaseURL + "/sign-in")).ok; } catch { return false; } }, "production app", 40_000);
    await openBrowser(width);
    await cdp.navigate(publicBaseURL + "/sign-in"); await rendered("Log in"); await installAnnouncements();
    await text("#email", fixture.owner.email, "Sign-in email"); await axControl("#email", "Email", width);
    await cdp.press("Tab"); assert.equal((await cdp.active()).id, "password", "Email is followed directly by password in keyboard order");
    await text("#password", fixture.password, "Sign-in password"); await axControl("#password", "Password", width);
    await enter('main button[type="submit"]', "Log in"); await pagePath("/dashboard"); await rendered("Home");
    currentStep = "Sign-in progress announcement";
    assert.ok((await announcements(width)).some((item) => item.role === "status" && item.text === "Signing in..."), "Sign-in progress enters the polite live region");
    passed(`Keyboard sign-in reaches seller Home at ${width} CSS pixels`);
    await sellerDestination("Your listings", "/listings", width); await pagePath(base + "/listings"); await rendered("Start a listing draft");
    await enter(`main a[href="${base}/listings/new"]`, "Start a listing draft"); await pagePath(base + "/listings/new"); await rendered("Create local listing draft"); await installAnnouncements();
    await target("#listing-product", "Optional source product"); await cdp.press("Tab");
    assert.equal((await cdp.active()).id, "listing-new-title", "Source product precedes title in logical keyboard order");
    await axControl("#listing-new-title", "Listing title", width);
    await cdp.type("   "); await enter('main button[type="submit"]', "Create local listing draft");
    await until(() => cdp.run(() => document.querySelector("#listing-new-title")?.getAttribute("aria-invalid") === "true"), "field-associated draft validation");
    assert.equal((await cdp.active()).id, "listing-new-title", "Validation returns focus to the affected title");
    assert.ok(await cdp.run(() => document.querySelector("#listing-new-title").getAttribute("aria-describedby") === "listing-create-error" && document.querySelector("#listing-create-error").getAttribute("role") === "alert"));
    await axControl("#listing-new-title", "Listing title", width);
    await snapshot(`draft-validation-${width}`, "#listing-new-title");
    const title = `PP063 keyboard draft ${width}`;
    await text("#listing-new-title", title, "Correct listing title"); await enter('main button[type="submit"]', "Save corrected local draft");
    const createAnnouncements = await announcements(width);
    assert.ok(createAnnouncements.some((item) => item.role === "alert" && item.text.startsWith("Enter a listing title")));
    assert.ok(createAnnouncements.some((item) => item.role === "status" && item.text === "Saving changes..."), "Draft save progress enters a polite live region");
    try {
      await until(() => cdp.run((base) => location.pathname.startsWith(base + "/listings/") && !location.pathname.endsWith("/new") && document.querySelector("#listing-title"), base), "saved draft editor", 12_000);
    } catch {
      const path = await cdp.run(() => location.pathname), id = path.split("/").at(-1);
      const endpoint = `/api/workspaces/${wid}/listing-library/${id}`;
      const status = await cdp.run(async (endpoint) => (await fetch(endpoint, { cache: "no-store" })).status, endpoint);
      await refresh();
      const reloadRecovered = await until(() => cdp.run(() => Boolean(document.querySelector("#listing-title"))), "editor after diagnostic refresh", 12_000).catch(() => false);
      report.createNavigationDiagnostic = { workspaceId: wid, listingId: id, apiStatus: status, reloadRecovered: Boolean(reloadRecovered) };
      throw new Error("The new draft navigation required a diagnostic refresh.");
    }
    const savedPath = await cdp.run(() => location.pathname), listingId = savedPath.split("/").at(-1);
    const stored = await database.prisma.listing.findUniqueOrThrow({ where: { id: listingId } }); assert.equal(stored.title, title);
    const revisedTitle = title + " saved";
    await installAnnouncements();
    await text("#listing-title", revisedTitle, "Edit the saved draft title");
    await enter('main form:has(#listing-title) button[type="submit"]', "Save local draft");
    await until(async () => (await database.prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).title === revisedTitle, "editor save persisted");
    await until(() => cdp.run(() => Boolean(document.querySelector("#listing-title")) && !document.querySelector('main form:has(#listing-title) fieldset')?.disabled), "editor after saved refresh");
    assert.ok((await announcements(width)).some((item) => item.role === "status" && item.text === "Saving changes..."), "Editor save exposes polite progress");
    await enter(`main a[href="${base}/listings"]`, "Back to Your listings"); await pagePath(base + "/listings");
    await enter(`main a[href^="${savedPath}"]`, "Reopen saved listing"); await pagePath(savedPath);
    assert.equal(await cdp.run(() => document.querySelector("#listing-title")?.value), revisedTitle);
    await snapshot(`draft-reopened-${width}`, "#listing-title");
    passed(`Draft validation, live save progress, saved identity and keyboard reopen pass at ${width} CSS pixels`, { workspaceId: wid, listingId });

    await sellerDestination("All orders", base + "/orders", width); await pagePath(base + "/orders"); await rendered("All orders");
    const orderId = fixture.readiness.order.order.id, orderPath = base + "/orders/" + orderId;
    await enter(`main a[href="${orderPath}"]`, "Open imported receipt"); await pagePath(orderPath); await rendered("Readiness for release");
    await enter(`a[href="#hold-${fixture.mappingHoldId}"]`, "Find SKU-specific supplier-mapping hold");
    assert.equal((await cdp.active()).id, "hold-" + fixture.mappingHoldId, "Hold summary anchor transfers focus to the affected hold");
    const before = await currentReadiness(fixture), originalLine = before.lines.find((line) => line.id === fixture.lineId);
    assert.ok(originalLine.sku && originalLine.holds.some((hold) => hold.id === fixture.wordingHoldId && hold.status === "open"));
    const targetSizes = await cdp.run((holdId, sku) => {
      const links = [...document.getElementById("hold-" + holdId).querySelectorAll(":scope > div > a")], boxes = links.map((link) => link.getBoundingClientRect());
      return { count: links.length, contextualName: links[0]?.textContent.includes(sku), heights: boxes.map((box) => box.height), separated: boxes.length === 2 && (boxes[1].top - boxes[0].bottom >= 7 || boxes[1].left - boxes[0].right >= 7) };
    }, fixture.mappingHoldId, originalLine.sku);
    assert.equal(targetSizes.count, 2); assert.ok(targetSizes.contextualName && targetSizes.separated && targetSizes.heights.every((height) => height >= 44));
    report.actionTargets.push({ width, ...targetSizes });
    passed(`Contextual hold actions have separate, spaced 44-pixel targets at ${width} CSS pixels`);
    await snapshot(`mapping-hold-${width}`, `#hold-${fixture.mappingHoldId}`);
    const action = originalLine.holds.find((hold) => hold.id === fixture.mappingHoldId).href;
    await enter(`#hold-${fixture.mappingHoldId} a[href="${action}"]`, "Resolve the affected SKU mapping"); await until(() => cdp.run(() => Boolean(document.querySelector('button[type="submit"]') && document.querySelector("main")?.textContent.includes("Save market mapping"))), "normal variant mapping editor");
    await installAnnouncements();
    const mappingForm = 'main form:has(button[type="button"])';
    await selectByValue(mappingForm + " fieldset label:first-of-type select", fixture.readiness.option.option.id, "Compatible supplier option");
    await selectByValue(mappingForm + " label:nth-of-type(2) select", fixture.readiness.print.approvalId, "Exact approved print file");
    await enter(mappingForm + ' button[type="submit"]', "Save market mapping");
    await until(async () => { const result = await currentReadiness(fixture), line = result.lines.find((item) => item.id === fixture.lineId); return line.holds.some((hold) => hold.id === fixture.mappingHoldId && hold.status === "resolved"); }, "recorded mapping correction");
    const mappingAnnouncements = await announcements(width);
    assert.ok(mappingAnnouncements.some((item) => item.text === "Saving changes..."));
    // Keyboard Alt+Left returns to the affected order, then Control+R performs
    // a true refresh. This is not a direct API mutation or fixture shortcut.
    await cdp.press("ArrowLeft", 1); await pagePath(orderPath); await refresh(); await rendered("Readiness for release");
    const after = await currentReadiness(fixture), affected = after.lines.find((item) => item.id === fixture.lineId);
    assert.ok(affected.holds.some((hold) => hold.id === fixture.mappingHoldId && hold.status === "resolved"));
    assert.ok(affected.holds.some((hold) => hold.id === fixture.wordingHoldId && hold.status === "open"));
    assert.equal(affected.ready, false, "The remaining wording hold still blocks this line"); assert.equal(after.lines.find((item) => item.id === fixture.siblingLineId).ready, true);
    await target(`a[href="#hold-${fixture.wordingHoldId}"]`, "Remaining unrelated wording hold");
    await cdp.press("Enter"); await snapshot(`mapping-resolved-${width}`, `#hold-${fixture.wordingHoldId}`);
    assert.ok(await cdp.run((mappingId, wordingId, lineId, siblingId) => document.getElementById("hold-" + mappingId)?.querySelector("h6")?.textContent.includes("Resolved") && document.getElementById("hold-" + wordingId)?.querySelector("h6")?.textContent.includes("Open") && document.getElementById("line-" + lineId)?.querySelector("h4")?.textContent === "On hold" && document.getElementById("line-" + siblingId)?.querySelector("h4")?.textContent === "Ready", fixture.mappingHoldId, fixture.wordingHoldId, fixture.lineId, fixture.siblingLineId));
    assert.ok(await cdp.run((holdId) => { const hold = document.getElementById("hold-" + holdId); return hold.textContent.includes("Original issue:") && hold.textContent.includes("Original next action:"); }, fixture.mappingHoldId), "Resolved hold instructions are explicitly historical");
    passed(`Keyboard mapping correction survives refresh; resolved/open text and independent holds remain correct at ${width} CSS pixels`, { workspaceId: wid, orderId, lineId: fixture.lineId, resolvedHoldId: fixture.mappingHoldId, retainedHoldId: fixture.wordingHoldId });
    await sellerDestination("Jobs and alerts", base + "/jobs", width); await pagePath(base + "/jobs"); await rendered("Operational alerts");
    const expectedStates = fixture.jobs.records.map((record) => ({ jobId: record.jobId, status: record.status }));
    for (const pass of ["initial", "refresh"]) {
      if (pass === "refresh") { await refresh(); await rendered("Operational alerts"); }
      await until(() => cdp.run((records) => records.every(({ jobId, status }) => document.querySelector(`[data-job-id="${jobId}"]`)?.getAttribute("data-job-status") === status), expectedStates), "persisted Jobs states");
      assert.ok(await cdp.run((records) => records.every(({ jobId, status }) => { const text = document.querySelector(`[data-job-id="${jobId}"]`).textContent.toLowerCase(); return text.includes(({ queued: "waiting", running: "in progress", completed: "completed", failed: "failed" })[status]); }), expectedStates), "Every job state has a visible text label");
    }
    await snapshot(`jobs-persisted-${width}`, `main a[href="${base}/jobs/${expectedStates[0].jobId}"]`);
    passed(`Waiting, in progress, completed and failed states survive Jobs refresh at ${width} CSS pixels`, { workspaceId: wid, records: expectedStates });
    await cleanup();
  }
  assert.deepEqual(report.browserErrors, []); assert.deepEqual(report.externalRequests, []);
  report.ok = true;
} catch (error) {
  // Fixture/provider exceptions can contain database URLs or private payloads.
  // Retain safe stage/command evidence, never their raw exception or page text.
  report.ok = false; report.error = "The keyboard journey did not complete."; report.failedStage = currentStep; report.errorType = error instanceof Error ? error.name : "UnknownError"; process.exitCode = 1;
  if (cdp) await cdp.screenshot("journey-failure").catch(() => {});
} finally {
  await cleanup();
  assert.equal(dirname(await realpath(artifacts)), await realpath(tmpdir())); assert.ok(basename(artifacts).startsWith("peppypress-accessible-journeys-"));
  report.runtimeCleaned = true; await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  console.log("ACCESSIBILITY_JOURNEYS_REPORT " + join(artifacts, "report.json"));
}
