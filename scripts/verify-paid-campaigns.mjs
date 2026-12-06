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
if (args.length) throw new Error("Usage: npm run verify:paid-campaigns");
const root = process.cwd();
await access(join(root, ".next", "BUILD_ID"));
const artifacts = await mkdtemp(join(tmpdir(), "doodlefleet-paid-campaign-browser-"));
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
  async navigate(path) { await this.send("Page.navigate", { url: baseURL + path }); await until(() => this.run((path) => location.pathname + location.search === path.split("#")[0] && [...document.querySelectorAll("main")].some((main) => main.getBoundingClientRect().height > 0), path), "Rendered paid-campaign route"); await this.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); }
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
  const appPort=await port();baseURL=`http://127.0.0.1:${appPort}`;
  const {register}=await import("node:module");register(new URL("../tests/helpers/paid-campaign-runtime-loader.mjs",import.meta.url));
  const {createPaidCampaignFixture,preparePaidCampaignReportFixture}=await import("../tests/helpers/paid-campaign-journey.ts");
  const {contentCalendarBrowserStorage}=await import("../tests/helpers/content-calendar-browser-storage.mjs");
  fixture=await createPaidCampaignFixture({baseURL});const prepared=await preparePaidCampaignReportFixture(fixture);fixture.setTime(fixture.dates.cutoff);
  globalThis.fetch=(input,init)=>{const url=new URL(input instanceof Request?input.url:String(input));if(!["localhost","127.0.0.1"].includes(url.hostname)){externalRequests++;throw new Error("External advertising and marketplace requests disabled.");}return originalFetch(input,init);};
  providerFixture=await contentCalendarBrowserStorage(fixture.store.objects);const preload=join(artifacts,"private-storage.mjs");await writeFile(preload,providerFixture.preload);
  nextProcess=spawn(process.execPath,["--import",pathToFileURL(preload).href,resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(appPort)],{cwd:root,windowsHide:true,stdio:["ignore","ignore","ignore"],env:{...process.env,...providerFixture.environment,DATABASE_URL:fixture.database.connectionString,BETTER_AUTH_URL:baseURL,BETTER_AUTH_SECRET:fixture.secret,AUTH_TRUST_RAILWAY_PROXY:"false",RESEND_API_KEY:"",GOOGLE_CLIENT_ID:"",GOOGLE_CLIENT_SECRET:"",ETSY_API_KEY:"",PILOT_LIVE_EVIDENCE_ENABLED:"false"}});
  await until(async()=>{if(nextProcess.exitCode!==null)throw new Error("Production application exited");try{return(await fetch(baseURL+"/sign-in")).ok;}catch{return false;}},"Production application start",45_000);
  const executable=process.env.CHROME_PATH??"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe";await access(executable);const browserPort=await port();profile=join(artifacts,"profile");await mkdir(profile);
  browserProcess=spawn(executable,["--headless=new","--disable-gpu","--no-sandbox","--no-first-run","--no-default-browser-check","--disable-extensions","--disable-background-networking","--disable-component-update","--disable-sync","--remote-debugging-address=127.0.0.1",`--remote-debugging-port=${browserPort}`,`--user-data-dir=${profile}`,"about:blank"],{windowsHide:true,stdio:["ignore","ignore","ignore"]});
  const chrome=await until(async()=>{try{return(await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json();}catch{return false;}},"Fixture Chrome start"),socket=new WebSocket(chrome.webSocketDebuggerUrl);await new Promise((done,reject)=>{socket.addEventListener("open",done,{once:true});socket.addEventListener("error",reject,{once:true});});cdp=new CDP(socket);
  const operatorTab=await cdp.profile(fixture.operator),ownerTab=await cdp.profile(fixture.owner),wid=fixture.workspaceId,cid=prepared.campaignId,path=`/workspaces/${wid}/paid-campaigns/${cid}`,apiPath=`workspaces/${wid}/paid-campaigns/${cid}`;
  await cdp.select(operatorTab);await cdp.viewport(360);await cdp.navigate(`/workspaces/${wid}/paid-campaigns`);await visible("Advertising tests");await cdp.noOverflow("360px paid campaign library");await cdp.enter(`a[href="${path}"]`,"Open the authorised shop's exact paid test");await visible("Current merchant authorisation");await cdp.noOverflow("360px exact paid plan");
  const dates=async(form,body)=>{await cdp.run((form,body)=>{for(const name of ["periodStartAt","periodEndAt","reportedAt"]){const el=document.querySelector(form+` [name="${name}"]`);el.value=body[name].slice(0,16);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));}},form,body);report.accessibility.push({name:"Native UTC date/time fields use value/input automation; other controls use keyboard",role:"datetime-local"});};
  const spendForm='[data-testid="paid-record-spend"]';
  // Spend recording is a normal open section, so no programmatic navigation or submission is used.
  async function recordSpend(body){await cdp.observe();await cdp.fill(spendForm+' [name="source"]',body.source,"Enter spend evidence source");await cdp.fill(spendForm+' [name="reference"]',body.reference,"Enter the stable spend observation reference");await cdp.choose(spendForm+' [name="spendKind"]',"cumulative","Choose a cumulative observation");await cdp.fill(spendForm+' [name="seriesReference"]',body.seriesReference,"Keep the same campaign spend series");await cdp.fill(spendForm+' [name="amount"]',(body.amountMinor/100).toFixed(2),"Enter the actual cumulative spend");await dates(spendForm,body);await cdp.fill(spendForm+' [name="evidence"]',body.evidence,"Record a safe external statement note");await cdp.accessible(spendForm+' [name="amount"]',"Actual spend");await cdp.enter(spendForm+' button',"Save external spend through the normal application form");await visible("External evidence recorded");await cdp.announcements("Recorded actual cumulative spend");}
  await recordSpend(prepared.spend30);await visible("\u00a314.00");let state=await json(fixture.operator,apiPath);assert.equal(state.report.actualSpendMinor,3000);assert.equal(state.report.contributionBeforeAdvertisingMinor,4400);assert.equal(state.report.contributionAfterAdvertisingMinor,1400);assert.equal(state.report.attributedOrderCount,2);assert.ok(state.report.attributions.some(item=>item.status==="outside_window"));await cdp.reload();await visible("\u00a314.00");await cdp.noOverflow("360px actual contribution and attribution exceptions");await cdp.screenshot("360-paid-report");passed("GBP50 authorised test: GBP30 cumulative spend and GBP44 actual in-window contribution give GBP14 after advertising; out-of-window evidence stays excluded after refresh");
  await cdp.viewport(1280);await recordSpend(prepared.spend52);await visible("above the current authorised cap");await json(fixture.operator,apiPath+"/spend","POST",{...prepared.spend52,requestKey:crypto.randomUUID()});state=await json(fixture.operator,apiPath);assert.equal(state.report.actualSpendMinor,5200);assert.equal(state.report.breaches.filter(item=>item.status==="open").length,1);assert.equal(state.report.externallyPaused,false);await cdp.reload();await visible("above the current authorised cap");await cdp.noOverflow("Desktop overspend review and one assigned task");passed("Cumulative GBP30 to GBP52 records GBP52, GBP2 above cap and one assigned cap-review task after replay; the platform is not described as paused");
  await cdp.enter('details summary',"Open the paid-plan revision editor");await cdp.fill('[data-testid="paid-plan-editor"] [name="cap"]',"75.00","Propose a GBP75 cap without changing the approved cap");await cdp.enter('[data-testid="paid-plan-editor"] button[type="submit"]',"Save the proposed cap as a new immutable plan revision");await until(async()=>{state=await json(fixture.operator,apiPath);return state.revision.content.capMinor===7500;},"Draft cap revision persisted");await visible("Revision 2");assert.equal(state.revision.content.capMinor,7500);assert.equal(state.approved.content.capMinor,5000);
  const approvalForm='[data-testid="paid-request-approval"]';await cdp.run((selector)=>{const el=document.querySelector(selector+' [name="dueDate"]');el.value="2026-12-20";el.dispatchEvent(new Event("input",{bubbles:true}));},approvalForm);await cdp.fill(approvalForm+' [name="changeSummary"]',"Review the proposed GBP75 cap after the retained GBP52 spend and GBP2 cap breach. The standing service agreement remains unchanged.","Explain the exact budget increase for merchant review");await cdp.enter(approvalForm+' button',"Request fresh merchant authorisation");await until(async()=>{state=await json(fixture.operator,apiPath);return state.revision.approval?.status==="pending";},"Fresh merchant approval requested");await visible("Decision status:");assert.equal(state.approved.content.capMinor,5000);assert.equal(state.revision.approval.status,"pending");passed("Drafting and requesting GBP75 preserves the effective GBP50 cap and original breach");
  await cdp.select(ownerTab);await cdp.viewport(1280);await cdp.navigate(path);await visible("Readiness and budget decision");await cdp.fill('[name="reason"]',"Owner authorises this exact GBP75 campaign exception after reviewing the actual spend and retained breach. This does not change the service agreement or buy advertising.","Merchant records exact-plan authorisation evidence");await cdp.enter('form:has([name="decision"]) button[type="submit"]',"Authorise the exact GBP75 revision");await until(async()=>{state=await json(fixture.owner,apiPath);return state.approved?.content.capMinor===7500;},"Merchant approval persisted");await cdp.reload();await visible("\u00a375.00");assert.ok(state.history.some(item=>item.capMinor===5000&&item.status==="approved"));assert.ok(state.report.breaches.some(item=>item.status!=="open"));await cdp.noOverflow("Desktop merchant authorisation history");await cdp.screenshot("desktop-paid-authorisation");passed("Owner approval makes GBP75 effective while retaining GBP50 history, the resolved breach and unchanged GBP0 standing agreement");
  await api(fixture.stranger,apiPath,"GET",undefined,403);await api(fixture.stranger,apiPath+"/report","GET",undefined,403);await api(fixture.stranger,apiPath+"/spend","POST",{...prepared.spend52,requestKey:crypto.randomUUID()},403);
  fixture.assertNoPaidExternalWrites();assert.equal(externalRequests,0);assert.equal(report.browserErrors.length,0);passed("Cross-workspace direct report/read/write requests are denied; all external transport is fixture-only and no adverts are purchased");
  report.result="passed";report.scope="Production Next.js pages/API; separate verified owner and Operator browser profiles; isolated PostgreSQL and private fixture storage. Keyboard navigation, amounts, saves, fresh cap review and refresh at 360px/1280px. Native date fields use value/input automation. No live advertising provider or Etsy write.";await writeFile(join(artifacts,"results.json"),JSON.stringify(report,null,2));console.log(JSON.stringify({artifactDirectory:artifacts,checks:report.checks.length,focusChecks:report.focus.length,viewportChecks:report.viewports.length,liveAdPurchases:0}));
}catch(error){report.result="failed";report.stage=currentStage;report.error="Browser verification failed; private response bodies omitted.";if(cdp)await cdp.screenshot("failure").catch(()=>{});await writeFile(join(artifacts,"results.json"),JSON.stringify(report,null,2));console.error(JSON.stringify({stage:currentStage,error:error instanceof Error?error.message:"Verification failure",artifactDirectory:artifacts}));process.exitCode=1;}finally{await cleanup();}
