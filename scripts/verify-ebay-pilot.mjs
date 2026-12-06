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
if (args.length) throw new Error("Usage: npm run verify:ebay-pilot");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-ebay-pilot-browser-"));
const report = { checks: [], focus: [], accessibility: [], viewports: [], screenshots: [], announcements: [], requests: [], browserErrors: [], blockedExternalRequests: 0, manualChecks: ["NVDA/JAWS or VoiceOver spoken output and reading order", "High-contrast/forced-colours, zoom and magnification", "Touch interaction"] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const originalFetch = globalThis.fetch;
let externalRequests = 0;
let mailProxy, providerFixture, fixture, nextProcess, browserProcess, cdp, profile, baseURL = "", currentStage = "Preparing isolated fixture";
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
      if (message.method === "Runtime.exceptionRevoked") (report.revokedExceptions??=[]).push({exceptionId:message.params.exceptionId});
      if (message.id) { const pending = this.pending.get(message.id); if (pending) { clearTimeout(pending.timer); this.pending.delete(message.id); if (message.error) pending.reject(new Error(message.error.message)); else pending.resolve(message.result); } }
      if (message.method === "Runtime.exceptionThrown") { report.browserErrors.push("Runtime exception (private details omitted)"); const details=message.params.exceptionDetails,description=details.exception?.description??""; (report.exceptionDiagnostics??=[]).push({stage:currentStage,route:report.currentRoute??null,className:details.exception?.className??"unknown",reactCode:description.match(/Minified React error #(\d+)/u)?.[1]??null,exceptionId:details.exceptionId,signal:description.includes("NEXT_HTTP_ERROR_FALLBACK")?"Next HTTP denial":description.includes("ChunkLoadError")?"Chunk load":description.includes("Cannot read properties")?"Missing property":description.includes("NEXT_REDIRECT")?"Next redirect":"Unclassified",frames:details.stackTrace?.callFrames?.slice(0,3).map(frame=>({functionName:frame.functionName,source:frame.url.split("?")[0].split("/").at(-1)}))??[]}); }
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
  async navigate(path) { report.currentRoute=path.replace(/[a-f0-9-]{36}/gu,":id"); await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path.split("#")[0] && document.readyState === "complete" && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered eBay pilot route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  async observe() { await this.run(() => { window.__assignedWorkAnnouncements = { saving: false, status: false, alert: false }; const observer = new MutationObserver(() => { for (const element of document.querySelectorAll('[role="status"],[role="alert"]')) { const content = element.textContent.trim(); if (element.getAttribute("role") === "status" && content) window.__assignedWorkAnnouncements.status = true; if (content === "Saving...") window.__assignedWorkAnnouncements.saving = true; if (element.getAttribute("role") === "alert" && content) window.__assignedWorkAnnouncements.alert = true; } }); observer.observe(document.body, { subtree: true, childList: true, characterData: true }); }); }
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
  const appPort=await port();baseURL=`http://127.0.0.1:${appPort}`;
  const {register}=await import("node:module");register(new URL("../tests/helpers/ebay-pilot-runtime-loader.mjs",import.meta.url));
  const {createJourneyFixture,runEbayPilotRehearsal}=await import("../tests/helpers/ebay-pilot-journey.ts");
  const {contentCalendarBrowserStorage}=await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture=await createJourneyFixture({baseURL});fixture.setTime(new Date(Date.now()-120000));
  const prepared=await runEbayPilotRehearsal(fixture,fixture.runAttempt);
  globalThis.fetch=(input,init)=>{const url=new URL(input instanceof Request?input.url:String(input));if(!["localhost","127.0.0.1"].includes(url.hostname)){externalRequests++;throw new Error("Live providers disabled in this isolated browser fixture.");}return originalFetch(input,init);};
  providerFixture=await contentCalendarBrowserStorage(fixture.store.objects);const preload=join(artifacts,"private-storage.mjs");await writeFile(preload,providerFixture.preload);
  nextProcess=spawn(process.execPath,["--import",pathToFileURL(preload).href,resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(appPort)],{cwd:root,windowsHide:true,stdio:["ignore","ignore","ignore"],env:{...process.env,...providerFixture.environment,DATABASE_URL:fixture.database.connectionString,BETTER_AUTH_URL:baseURL,BETTER_AUTH_SECRET:fixture.secret,AUTH_TRUST_RAILWAY_PROXY:"false",RESEND_API_KEY:"",GOOGLE_CLIENT_ID:"",GOOGLE_CLIENT_SECRET:"",ETSY_API_KEY:"",PILOT_LIVE_EVIDENCE_ENABLED:"false"}});
  await until(async()=>{if(nextProcess.exitCode!==null)throw new Error("Production application exited");try{return(await fetch(baseURL+"/sign-in")).ok;}catch{return false;}},"Production application start",45_000);
  let chrome=process.env.CHROME_PATH;
  if(!chrome){for(const candidate of ["C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"]){if(await access(candidate).then(()=>true,()=>false)){chrome=candidate;break;}}}
  assert.ok(chrome,"Install Chrome or set CHROME_PATH to its executable.");await access(chrome);const chromePort=await port();profile=join(artifacts,"chrome-profile");await mkdir(profile);
  // This browser handles isolated fixture data in its own disposable profile;
  // CDP and the server preload deny external transports. The flags avoid a
  // restricted Windows GPU-child crash without changing the application.
  browserProcess=spawn(chrome,["--headless=new","--disable-gpu","--disable-software-rasterizer","--no-sandbox","--no-first-run","--no-default-browser-check",`--remote-debugging-port=${chromePort}`,`--user-data-dir=${profile}`,"about:blank"],{windowsHide:true,stdio:"ignore"});
  const browser=await until(async()=>{try{return(await(await fetch(`http://127.0.0.1:${chromePort}/json/version`)).json()).webSocketDebuggerUrl;}catch{return null;}},"Chrome/CDP start");
  const socket=new WebSocket(browser);await once(socket,"open");cdp=new CDP(socket);
  const wid=fixture.workspaceId,sid=fixture.shop.id,path=`/workspaces/${wid}/shops/${sid}/connections/ebay-pilot`,apiPath=`workspaces/${wid}/shops/${sid}/ebay-pilot`;
  const ownerTab=await cdp.profile(fixture.owner);await cdp.viewport(1280);await cdp.navigate(path);await visible("eBay pilot checklist");await visible("Rehearsal: Complete");await cdp.noOverflow("1280px owner pilot and launch evidence");
  await cdp.accessible('#scope [name="sellerAccountId"]',"eBay seller account identifier");await cdp.accessible('#scope [name="responsibleId"]',"Responsible operator");
  await cdp.target('#scope input[name="variantIds"]',"Keyboard selection of the exact approved SKU");
  await cdp.target('a[href="#listing-preview"]',"Keyboard navigation to listing previews");await cdp.enter('a[href="#listing-preview"]',"Open preview section");await visible("aspects.Type");
  assert.equal(await cdp.run(()=>document.querySelector('#launch-evidence').textContent.includes("Live sign-off: Outstanding")),true);passed("Fixture completion is visibly separate from live sign-off, with exact missing Type and shop context");
  await cdp.navigate(`/workspaces/${wid}/orders/${prepared.shippedOrder.orderId}/transactions`);await visible("Order income, charges and exceptions");
  assert.equal(await cdp.run(()=>document.querySelector("main").textContent.includes("Etsy receipt")),false);
  await visible("eBay");await cdp.enter(`a[href="${path}#order-${prepared.shippedOrder.id}"]`,"Trace the financial order to its exact eBay pilot source");await visible("eBay pilot checklist");
  assert.equal(await cdp.run((path,orderId)=>location.pathname===path && location.hash===`#order-${orderId}`,path,prepared.shippedOrder.id),true);passed("Order finance labels the eBay source and keyboard navigation returns to the exact pilot order");
  await cdp.viewport(360);await cdp.navigate(path);await visible("eBay pilot checklist");await cdp.noOverflow("360px owner pilot");
  await cdp.enter('#requirements summary',"Open requirement evidence using the keyboard");await cdp.accessible('#requirements [name="reference"]',"Evidence reference");await cdp.fill('#requirements [name="reference"]',"PP058-BROWSER-RANGE-CHECK","Record a safe requirement reference");await cdp.fill('#requirements [name="notes"]',"The selected shop and exact SKU range were rechecked. Fixture evidence remains separate from live authorisation.","Record the next safe action");
  await cdp.run(()=>{const input=document.querySelector('#requirements [name="checkedAt"]');input.value=new Date(Date.now()-1000).toISOString().slice(0,16);input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));});
  const before=(await json(fixture.owner,apiPath)).checks.length;await cdp.observe();await cdp.enter('#requirements form button[type="submit"]',"Save evidence on the normal selected-shop API");await until(async()=>{const state=await json(fixture.owner,apiPath);return state.checks.length===before+1;},"Requirement evidence persisted");await until(()=>cdp.run(()=>document.querySelector('[data-testid="ebay-pilot-notice"]').textContent.includes("Requirement evidence recorded")),"Saved evidence announced");await cdp.announcements("360px saved requirement evidence");await cdp.noOverflow("360px saved evidence");await cdp.screenshot("owner-360");
  await cdp.navigate(path);await visible("PP058-BROWSER-RANGE-CHECK");passed("Keyboard evidence entry, save announcement and persisted refresh at 360px; native date input uses value/input automation");
  await cdp.profile(fixture.operator);await cdp.viewport(360);await cdp.navigate(path);await visible("CosyHousePrints");await visible("Test progress");assert.equal(await cdp.run(()=>Boolean(document.querySelector('#scope button[type="submit"]'))),false);await cdp.noOverflow("360px assigned Operator checklist");
  const state=await json(fixture.operator,apiPath);const privateImage=state.previews.find(item=>item.source.images.length).source.images[0].href;assert.equal((await fetch(baseURL+privateImage,{headers:{cookie:fixture.operator.cookie}})).status,200);
  await api(fixture.operator,`workspaces/${wid}/shops/${fixture.secondShop.id}/ebay-pilot`,"GET",undefined,403);await api(fixture.stranger,apiPath,"GET",undefined,403);passed("Named Operator opens only the approved shop and private images; ordinary membership cannot configure it");
  await fixture.database.prisma.workspaceMembership.deleteMany({where:{workspaceId:wid,userId:fixture.operator.id}});await api(fixture.operator,apiPath,"GET",undefined,403);assert.equal((await fetch(baseURL+privateImage,{headers:{cookie:fixture.operator.cookie}})).status,403);await cdp.send("Page.navigate",{url:baseURL+path});await until(()=>cdp.run((path)=>location.pathname===path && document.readyState==="complete" && !document.querySelector("#scope") && document.body.textContent.includes("404"),path),"Revoked pilot page denied");
  await cdp.select(ownerTab);await cdp.viewport(1280);await cdp.navigate(`/workspaces/${wid}/ebay-pilots`);await visible("eBay disabled");await cdp.noOverflow("1280px shop-scoped pilot index");passed("Revocation denies the saved page and actual copied image URL; another shop remains disabled");
  assert.equal(externalRequests,0);assert.equal(report.browserErrors.length,0);assert.equal(prepared.complete.rehearsalComplete,true);
  report.result="passed";report.scope="Production Next seller routes with isolated PostgreSQL and private fixture storage, owner and assigned Operator profiles at360px/1280px. Seeding runs the actual fixture HTTP/worker journey. Production eBay registry stays empty: browser checks preparation, evidence, persisted progress and live gate; fixture HTTP tests cover execution. No live eBay or PrintShrimp call.";await writeFile(join(artifacts,"results.json"),JSON.stringify(report,null,2));console.log(JSON.stringify({artifactDirectory:artifacts,checks:report.checks.length,focusChecks:report.focus.length,viewportChecks:report.viewports.length,externalRequests}));
}catch(error){report.result="failed";report.stage=currentStage;report.error="Browser verification failed; private response bodies omitted.";if(cdp)await cdp.screenshot("failure").catch(()=>{});await writeFile(join(artifacts,"results.json"),JSON.stringify(report,null,2));console.error(JSON.stringify({stage:currentStage,error:error instanceof Error?error.message:"Verification failure",artifactDirectory:artifacts}));process.exitCode=1;}finally{await cleanup();}
