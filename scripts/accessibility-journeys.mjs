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
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-accessible-journeys-"));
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
    await this.run(() => { window.__journeyNavigationMarker = true; });
    await this.send("Page.navigate", { url });
    await until(async () => await this.run((expected) => window.__journeyNavigationMarker === undefined && location.href.startsWith(expected) && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), url), "navigation " + redactPath(url));
    await this.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  }
  async cookies(identity, baseURL) {
    await this.send("Network.clearBrowserCookies");
    await this.send("Network.setCookies", { cookies: identity.cookies.map((cookie) => ({ ...cookie, url: baseURL, secure: baseURL.startsWith("https:"), httpOnly: true, sameSite: "Lax" })) });
  }
  async waitHome(path, workspaceName) {
    await until(() => this.run((expected, name) => {
      const main = [...document.querySelectorAll("main")].find((element) => element.getBoundingClientRect().height > 0);
      const header = document.querySelector("[data-seller-header]"), active = header?.querySelector('select[aria-label="Switch workspace"]')?.selectedOptions[0] ?? header?.querySelector("[data-active-workspace]");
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
        if (["Saving changes...", "Signing in...", "Your draft listing has been created.", "Draft saved.", "Enter a listing title, or choose a source product.", "Mapping saved for this market. Current production readiness is shown above.", "Local draft saved. Open the saved preview to inspect these values."].includes(text)) {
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
function sellerNav(width) { return `[aria-label="Seller ${width === 360 ? "mobile navigation" : "navigation"}"]`; }
async function closeSellerMenu(width) {
  if (width !== 360) return;
  await cdp.press("Escape");
  await until(() => cdp.run(() => !document.querySelector('[role="dialog"]')), "seller menu closed after Escape");
}
async function openSellerMenu(width, checkEscape = false) {
  if (width !== 360) return;
  await until(() => cdp.run(() => {
    const menu = document.querySelector('[role="dialog"]');
    return !menu || menu.getAttribute("data-state") !== "closed" && !menu.hasAttribute("data-closed") && menu.getAnimations().every((animation) => animation.playState !== "running");
  }), "seller menu transition settled");
  if (!await cdp.run(() => Boolean(document.querySelector('[role="dialog"]')))) {
    await enter('button[aria-label="Open seller menu"]', "Open seller menu");
    await until(() => cdp.run(() => document.querySelector('[role="dialog"]')?.getBoundingClientRect().height > 0), "seller navigation dialog");
    await until(() => cdp.run(() => document.querySelector('[role="dialog"]')?.getAnimations().every((animation) => animation.playState !== "running")), "seller menu animation settled");
  }
  if (checkEscape) {
    await closeSellerMenu(width);
    await until(() => cdp.run(() => document.activeElement?.getAttribute("aria-label") === "Open seller menu"), "menu trigger focus return");
    assert.ok(await cdp.run(() => document.activeElement?.getAttribute("aria-label") === "Open seller menu"), "Escape returns focus to the menu trigger");
    passed("Mobile menu closes with Escape and restores its keyboard trigger");
    await cdp.press("Enter");
    await until(() => cdp.run(() => { const menu = document.querySelector('[role="dialog"]'); return menu && menu.getAnimations().every((animation) => animation.playState !== "running"); }), "seller menu reopened");
  }
}
async function expandDestination(href, width) {
  const nav = sellerNav(width), selector = `${nav} details:not([open]):has(a[href="${href}"]) > summary`;
  for (let level = 0; level < 4; level++) {
    const closed = await cdp.run((selector) => document.querySelectorAll(selector).length, selector);
    if (!closed) return;
    await enter(selector, "Expand destination group");
    await until(() => cdp.run((selector, count) => document.querySelectorAll(selector).length < count, selector, closed), "keyboard group expanded");
  }
  throw new Error("Destination groups did not expand");
}
async function sellerDestination(label, href, width) {
  await openSellerMenu(width, true);
  await expandDestination(href, width);
  await enter(`${sellerNav(width)} a[href="${href}"]`, label);
  if (width === 360) await until(() => cdp.run(() => !document.querySelector('[role="dialog"]')), "seller menu closed after navigation");
}
async function shellChecks(width, workspaceName) {
  currentStep = "Compact seller shell";
  const shell = await cdp.run((workspaceName) => {
    const header = document.querySelector("[data-seller-header]"), box = header.getBoundingClientRect();
    const active = header.querySelector('select[aria-label="Switch workspace"]')?.selectedOptions[0] ?? header.querySelector("[data-active-workspace]");
    return { height: box.height, width: box.width, workspace: active?.textContent.includes(workspaceName), footer: document.querySelector("footer")?.textContent.includes("DoodleFleet"), desktopNavInHeader: Boolean(header.querySelector('[aria-label="Seller navigation"]')) };
  }, workspaceName);
  assert.ok(shell.workspace && shell.footer, "The shell names its active workspace and preserves the seller footer");
  if (width === 1280) assert.ok(shell.height <= 80 && !shell.desktopNavInHeader, "Desktop header occupies a single compact row above the sidebar");
  await cdp.screenshot(`seller-shell-${width}`);
  await openSellerMenu(width);
  if (width === 360) await cdp.screenshot("seller-sheet-360");
  assert.ok(await cdp.run((nav) => {
    const menu = document.querySelector(nav);
    return menu && !menu.querySelector('a[href*="ebay-pilot"],a[href*="storefront-pilot"]');
  }, sellerNav(width)), "Global seller navigation excludes shop-level pilots");
  await cdp.noOverflow(`grouped seller shell ${width}`);
  await closeSellerMenu(width);
  passed(`Compact grouped shell, workspace context and pilot visibility pass at ${width} CSS pixels`, shell);
}
async function groupedNavigationChecks(width, base) {
  await sellerDestination("Open Studio artwork", base + "/artwork", width);
  await pagePath(base + "/artwork");
  await cdp.navigate(publicBaseURL + base + "/artwork");
  await openSellerMenu(width);
  currentStep = "Direct route opens active navigation group";
  assert.ok(await cdp.run((nav, href) => {
    const link = document.querySelector(`${nav} a[href="${href}"]`);
    if (link?.getAttribute("aria-current") !== "page") return false;
    for (let parent = link.parentElement; parent; parent = parent.parentElement) if (parent.tagName === "DETAILS" && !parent.open) return false;
    return Boolean(link.closest('[data-navigation-group="studio"]'));
  }, sellerNav(width), base + "/artwork"), "A direct artwork URL opens Studio and identifies the current page");
  await target(`${sellerNav(width)} [data-navigation-group="studio"] > summary`, "Studio group keyboard control");
  await axControl(`${sellerNav(width)} [data-navigation-group="studio"] > summary`, "Studio", width);
  await cdp.press("Enter");
  assert.ok(await cdp.run((nav) => !document.querySelector(`${nav} [data-navigation-group="studio"]`).open, sellerNav(width)), "Keyboard collapses Studio");
  await cdp.press("Enter");
  assert.ok(await cdp.run((nav) => document.querySelector(`${nav} [data-navigation-group="studio"]`).open, sellerNav(width)), "Keyboard expands Studio");
  await closeSellerMenu(width);
  await sellerDestination("Create a draft anchor", "/dashboard#create-draft", width);
  await pagePath("/dashboard");
  await until(() => cdp.run(() => location.hash === "#create-draft" && Boolean(document.getElementById("create-draft"))), "personal create-draft anchor preserved");
  passed(`Studio keyboard disclosure, direct-link current state and create-draft anchor pass at ${width} CSS pixels`);
}
async function installFixtureSession(identity) {
  await cdp.send("Network.clearBrowserCookies");
  await cdp.send("Network.setCookies", { cookies: identity.cookie.split("; ").map((entry) => {
    const separator = entry.indexOf("=");
    return { name: entry.slice(0, separator), value: entry.slice(separator + 1), url: publicBaseURL, httpOnly: true, secure: false, sameSite: "Lax" };
  }) });
  await cdp.navigate(publicBaseURL + "/dashboard");
  await rendered("Home");
}
async function workspaceSwitchChecks(fixture, width) {
  await installFixtureSession(fixture.operator);
  await cdp.waitHome("/dashboard", fixture.personalWorkspace.name);
  await openSellerMenu(width);
  assert.ok(await cdp.run((nav) => [...document.querySelectorAll(`${nav} a`)].some((link) => link.getAttribute("href")?.endsWith("/orders")), sellerNav(width)), "Personal workspace exposes owner destinations");
  await closeSellerMenu(width);
  const selector = '[data-seller-header] select[aria-label="Switch workspace"]';
  await target(selector, "Switch to assigned workspace");
  await axControl(selector, "Switch workspace", width);
  const order = await cdp.run((selector, workspaceId) => [...document.querySelector(selector).options].findIndex((option) => option.value === workspaceId), selector, fixture.workspace.id);
  assert.ok(order === 0 || order === 1, "The switcher offers only the two authorised fixture workspaces");
  await cdp.press(order === 0 ? "Home" : "End");
  await cdp.waitHome(`/workspaces/${fixture.workspace.id}`, fixture.workspace.name);
  await openSellerMenu(width);
  assert.ok(await cdp.run((nav, workspaceId) => {
    const menu = document.querySelector(nav), links = [...menu.querySelectorAll("a")];
    return links.some((link) => link.getAttribute("href") === `/workspaces/${workspaceId}/artwork`) && !links.some((link) => link.getAttribute("href") === `/workspaces/${workspaceId}/orders` || link.getAttribute("href") === `/workspaces/${workspaceId}/connections`) && Boolean(menu.querySelector('[data-navigation-group="work"]'));
  }, sellerNav(width), fixture.workspace.id), "Switching to an operator workspace updates URL context, removes owner-only destinations and promotes Work");
  await closeSellerMenu(width);
  await target(selector, "Return to personal workspace");
  await cdp.press(order === 0 ? "End" : "Home");
  await cdp.waitHome("/dashboard", fixture.personalWorkspace.name);
  await installFixtureSession(fixture.stranger);
  await shellChecks(width, fixture.foreignWorkspace.name);
  assert.equal(await cdp.run(() => document.querySelectorAll('[data-seller-header] select[aria-label="Switch workspace"]').length), 0, "A single-workspace seller has no redundant shell switcher");
  passed(`Keyboard workspace switching refreshes role visibility and preserves personal/shared Home routes at ${width} CSS pixels`);
}
async function assertEmptyWorkspace(workspaceId, width) {
  currentStep = "Genuinely empty seller fixture";
  const [listings, shops, tasks, connections, orders, approvals] = await Promise.all([
    database.prisma.listing.count({ where: { workspaceId } }),
    database.prisma.shop.count({ where: { workspaceId } }),
    database.prisma.workspaceTask.count({ where: { workspaceId } }),
    database.prisma.marketplaceConnection.count({ where: { workspaceId } }),
    database.prisma.order.count({ where: { workspaceId } }),
    database.prisma.approvalRequest.count({ where: { workspaceId } }),
  ]);
  assert.deepEqual({ listings, shops, tasks, connections, orders, approvals }, { listings: 0, shops: 0, tasks: 0, connections: 0, orders: 0, approvals: 0 }, "First-run seller starts with no seeded work, shop, order or approval history");
  passed(`First-run seller has zero listings, shops, tasks, connections, orders and approvals before sign-in at ${width} CSS pixels`);
}
async function draftVisibleOnHome(workspaceId, title, width) {
  const listing = await until(() => database.prisma.listing.findFirst({ where: { workspaceId, title }, select: { id: true, title: true, workspaceId: true, ownerId: true } }), "Home draft saved in the selected workspace");
  await until(() => cdp.run((id, title) => {
    const item = document.querySelector(`[data-draft-id="${id}"]`);
    return document.querySelector("#in-progress-heading")?.textContent.trim() === "In progress" && item?.querySelector("h3")?.textContent.trim() === title && item.querySelector("a")?.textContent.includes("Continue editing");
  }, listing.id, title), "new draft immediately visible in In progress without refresh");
  assert.equal(await database.prisma.listing.count({ where: { workspaceId, title } }), 1, "One submission creates one draft");
  assert.ok(await cdp.run((id, title) => {
    const main = document.querySelector("main"), item = main.querySelector(`[data-draft-id="${id}"]`);
    return main.querySelectorAll(`[data-draft-id="${id}"]`).length === 1 && item.querySelectorAll("h3").length === 1 && [...main.querySelectorAll("h2")].every((heading) => heading.textContent !== "Create your first listing") && item.textContent.split(title).length === 2;
  }, listing.id, title), "Returning Home renders the draft once and replaces the first-run message");
  await cdp.noOverflow(`Home draft saved ${width}`);
  return listing;
}
async function firstRunHomeChecks(fixture, width) {
  const { identity, workspace } = fixture.firstRun;
  await assertEmptyWorkspace(workspace.id, width);
  await cdp.send("Network.clearBrowserCookies");
  // This regression intentionally exercises workspace Home; ordinary sign-in
  // now resumes the seller's connected shop instead.
  await cdp.navigate(publicBaseURL + "/sign-in?returnTo=%2Fdashboard");
  await rendered("Log in");
  await text("#email", identity.email, "First-run seller email");
  await text("#password", fixture.password, "First-run seller password");
  await enter('main button[type="submit"]', "First-run seller signs in");
  await cdp.waitHome("/dashboard", workspace.name);
  await rendered("Create your first listing");
  currentStep = "Focused first-run Home";
  assert.ok(await cdp.run(() => {
    const main = document.querySelector("main"), form = main.querySelector("#create-draft form");
    return main.querySelectorAll("#create-draft form").length === 1 && form?.querySelectorAll('input:not([type="hidden"])').length === 1 && form.querySelector('button[type="submit"]')?.textContent === "Create my first draft" && !main.querySelector("#in-progress-heading,#attention-heading,#summary-heading,#milestone-heading");
  }), "An empty seller gets one title-only first step without empty operational panels");
  await snapshot(`home-first-run-${width}`, '#create-draft input[name="title"]');
  await text('#create-draft input[name="title"]', "   ", "Reject a whitespace-only first listing title");
  await enter('#create-draft button[type="submit"]', "Validate the first draft title on the server");
  await until(() => cdp.run(() => {
    const input = document.querySelector('#create-draft input[name="title"]'), error = document.getElementById("create-listing-error");
    return input?.getAttribute("aria-invalid") === "true" && input.getAttribute("aria-describedby") === error?.id && error?.getAttribute("role") === "alert";
  }), "first-run server validation associated with the title field");
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0, "Whitespace validation cannot create an empty listing");
  const title = `First Home draft ${width}`;
  await installAnnouncements();
  await text('#create-draft input[name="title"]', title, "First listing title only");
  const postsBefore = report.postRequests.filter(({ path }) => path === "/dashboard").length;
  await enter('#create-draft button[type="submit"]', "Create my first draft once");
  const listing = await draftVisibleOnHome(workspace.id, title, width), editorPath = `/workspaces/${workspace.id}/listings/${listing.id}`;
  assert.equal(report.postRequests.filter(({ path }) => path === "/dashboard").length - postsBefore, 1, "The first draft uses one normal form submission");
  await until(() => cdp.run(() => [...document.querySelectorAll('[role="status"]')].some((element) => element.textContent.trim() === "Your draft listing has been created.")), "first draft success announcement survives Home update");
  assert.ok((await announcements(width)).some((item) => item.role === "status" && item.text === "Your draft listing has been created."), "First draft creation announces success politely");
  await snapshot(`home-post-save-${width}`, `[data-draft-id="${listing.id}"] a[href="${editorPath}"]`);
  await cdp.press("Enter");
  await pagePath(editorPath);
  await until(() => cdp.run((title) => document.querySelector("#listing-title")?.value === title, title), "Continue editing opens the existing saved editor");
  await enter('main a[href="/dashboard"]', "Return to personal Home after first draft");
  await pagePath("/dashboard");
  await refresh();
  await draftVisibleOnHome(workspace.id, title, width);
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 1, "One refresh retains exactly the original first draft");
  passed(`Title-only first-run save updates Home immediately, opens the existing editor and survives one refresh without duplication at ${width} CSS pixels`, { workspaceId: workspace.id, listingId: listing.id });

  await installFixtureSession(fixture.unrelated.identity);
  await rendered("Create your first listing");
  assert.ok(await cdp.run((title, id) => !document.querySelector("main")?.textContent.includes(title) && !document.querySelector(`[data-draft-id="${id}"]`), title, listing.id), "An unrelated seller sees no other seller's Home draft");
  await cdp.run(() => { window.__journeyNavigationMarker = true; });
  await cdp.send("Page.navigate", { url: publicBaseURL + editorPath });
  await until(() => cdp.run((path, title) => window.__journeyNavigationMarker === undefined && location.pathname === path && document.readyState === "complete" && !document.querySelector("#listing-title") && !document.body.textContent.includes(title) && document.body.textContent.includes("404"), editorPath, title), "unrelated seller direct draft URL denied");
  passed(`Unrelated seller Home and direct editor URL remain isolated at ${width} CSS pixels`);
}
async function shopFirstHomeChecks(fixture, width) {
  const { identity, workspace } = fixture.shopFirst;
  await assertEmptyWorkspace(workspace.id, width);
  await installFixtureSession(identity);
  await rendered("Create your first listing");
  await enter(`main a[href="/workspaces/${workspace.id}/shops/setup"]`, "Choose shop setup before a draft");
  await pagePath(`/workspaces/${workspace.id}/shops/setup`);
  const shopName = `First local shop ${width}`;
  await text("#local-shop-name", shopName, "Shop-first local shop name");
  await enter('main form:has(#local-shop-name) button[type="submit"]', "Save the first local shop");
  const shop = await until(() => database.prisma.shop.findFirst({ where: { workspaceId: workspace.id, name: shopName }, select: { id: true } }), "first local shop persisted");
  await pagePath(`/workspaces/${workspace.id}/shops/${shop.id}/setup`);
  await enter('main a[href="/dashboard"]', "Return Home after shop-first setup");
  await pagePath("/dashboard");
  await until(() => cdp.run((shopName) => Boolean(document.querySelector('#create-draft input[name="title"]')) && document.querySelector("main").textContent.includes(shopName), shopName), "shop-first Home still offers the next listing draft");
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0, "Shop-first setup does not create a listing draft");
  assert.ok(await cdp.run(() => !document.querySelector("#in-progress-heading") && ![...document.querySelectorAll("main h2")].some((heading) => heading.textContent === "Create your first listing")), "Persisted shop state removes first-run messaging without an empty In progress panel");
  await cdp.noOverflow(`shop-first Home ${width}`);
  const title = `Shop-first Home draft ${width}`;
  await text('#create-draft input[name="title"]', title, "Create a listing after shop-first setup");
  const postsBefore = report.postRequests.filter(({ path }) => path === "/dashboard").length;
  await enter('#create-draft button[type="submit"]', "Save the shop-first seller's draft once");
  const listing = await draftVisibleOnHome(workspace.id, title, width);
  assert.equal(report.postRequests.filter(({ path }) => path === "/dashboard").length - postsBefore, 1);
  assert.equal(listing.ownerId, identity.id);
  passed(`Shop-first onboarding returns Home and creates its next draft immediately at ${width} CSS pixels`, { workspaceId: workspace.id, listingId: listing.id });
}
async function sharedHomeChecks(fixture, width) {
  const base = `/workspaces/${fixture.workspace.id}`;
  await installFixtureSession(fixture.operator);
  await cdp.navigate(publicBaseURL + base);
  const title = `Shared Home draft ${width}`;
  await text('#create-draft input[name="title"]', title, "Create a shared workspace draft");
  const postsBefore = report.postRequests.filter(({ path }) => path === base).length;
  await enter('#create-draft button[type="submit"]', "Save the shared Home draft once");
  const listing = await draftVisibleOnHome(fixture.workspace.id, title, width);
  assert.equal(report.postRequests.filter(({ path }) => path === base).length - postsBefore, 1);
  assert.equal(listing.ownerId, fixture.owner.id, "A shared draft belongs to the selected workspace owner");
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: fixture.personalWorkspace.id, title } }), 0, "A shared draft does not enter the operator's personal workspace");
  await enter(`[data-draft-id="${listing.id}"] a[href="${base}/listings/${listing.id}"]`, "Continue editing the shared workspace draft");
  await pagePath(`${base}/listings/${listing.id}`);
  await until(() => cdp.run((title) => document.querySelector("#listing-title")?.value === title, title), "shared continuation uses the existing listing editor");
  await installFixtureSession(fixture.reviewer);
  await cdp.navigate(publicBaseURL + base);
  await rendered("Needs your attention");
  assert.ok(await cdp.run((href, id) => {
    const attention = document.getElementById("attention-heading")?.closest("section"), progress = document.getElementById("your-listings"), view = document.querySelector(`[data-draft-id="${id}"] a`);
    return !document.querySelector("#create-draft form") && Boolean(document.querySelector(`main a[href="${href}"]`)) && Boolean(attention?.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING) && view?.textContent.trim() === "View draft";
  }, `${base}/approvals/${fixture.reviewerApproval.id}`, listing.id), "Reviewer Home puts its pending approval before read-only drafts");
  await enter(`[data-draft-id="${listing.id}"] a[href="${base}/listings/${listing.id}"]`, "Reviewer opens the saved read-only draft");
  await pagePath(`${base}/listings/${listing.id}`);
  await rendered("Your Reviewer access allows you to inspect this saved draft");
  assert.ok(await cdp.run(() => !document.querySelector("#listing-title")), "Reviewer draft view exposes no editable title field");
  await enter(`main a[href="${base}"]`, "Reviewer returns to workspace Home");
  await pagePath(base);
  await enter(`main a[href="${base}/approvals/${fixture.reviewerApproval.id}"]`, "Open the reviewer's pending title approval");
  await pagePath(`${base}/approvals/${fixture.reviewerApproval.id}`);
  await rendered("Decide this version");
  passed(`Shared Home drafts retain workspace ownership and Reviewer Home retains its pending approval at ${width} CSS pixels`, { workspaceId: fixture.workspace.id, listingId: listing.id, approvalId: fixture.reviewerApproval.id });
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
    for (const workspace of [fixture.workspace, fixture.personalWorkspace, fixture.foreignWorkspace]) {
      workspace.name = (await database.prisma.workspace.findUniqueOrThrow({ where: { id: workspace.id }, select: { name: true } })).name;
    }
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
    await cdp.navigate(publicBaseURL + "/sign-in?returnTo=%2Fdashboard"); await rendered("Log in"); await installAnnouncements();
    await text("#email", fixture.owner.email, "Sign-in email"); await axControl("#email", "Email", width);
    await cdp.press("Tab"); assert.equal((await cdp.active()).id, "password", "Email is followed directly by password in keyboard order");
    await text("#password", fixture.password, "Sign-in password"); await axControl("#password", "Password", width);
    await enter('main button[type="submit"]', "Log in"); await pagePath("/dashboard"); await rendered("Home");
    currentStep = "Sign-in progress announcement";
    assert.ok((await announcements(width)).some((item) => item.role === "status" && item.text === "Signing in..."), "Sign-in progress enters the polite live region");
    passed(`Keyboard sign-in reaches seller Home at ${width} CSS pixels`);
    await shellChecks(width, fixture.workspace.name);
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
    await groupedNavigationChecks(width, base);
    await workspaceSwitchChecks(fixture, width);
    await openSellerMenu(width);
    await target(`${sellerNav(width)} a[href^="/settings/people"]`, "Settings remains easy to reach");
    await enter(width === 360 ? '[role="dialog"] [data-slot="sheet-footer"] button' : '[data-seller-sidebar] button', "Sign out from seller navigation");
    await pagePath("/sign-in");
    await rendered("Log in");
    passed(`Settings and Sign out remain reachable from the keyboard at ${width} CSS pixels`);
    await cdp.navigate(publicBaseURL + "/");
    currentStep = "Public site shell remains separate";
    assert.ok(await cdp.run(() => Boolean(document.querySelector("header.public-header")) && !document.querySelector("[data-seller-header],[data-seller-sidebar]")), "The public site retains its own header and navigation");
    await target('header.public-header a[aria-label="DoodleFleet home"]', "Public DoodleFleet home link");
    passed(`Public header remains available from the keyboard at ${width} CSS pixels`);
    await firstRunHomeChecks(fixture, width);
    await shopFirstHomeChecks(fixture, width);
    await sharedHomeChecks(fixture, width);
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
  assert.equal(dirname(await realpath(artifacts)), await realpath(tmpdir())); assert.ok(basename(artifacts).startsWith("doodlefleet-accessible-journeys-"));
  report.runtimeCleaned = true; await writeFile(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  console.log("ACCESSIBILITY_JOURNEYS_REPORT " + join(artifacts, "report.json"));
}
