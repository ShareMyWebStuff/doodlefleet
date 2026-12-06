import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { cpus, availableParallelism, platform, release, totalmem, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const percentile = (values, percentile) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * percentile) - 1)] ?? null;
const summary = (values) => ({ count: values.length, p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95), minMs: values.length ? Math.min(...values) : null, maxMs: values.length ? Math.max(...values) : null });
const rounded = (value) => Number(value.toFixed(2));
async function listen(server) { await new Promise((resolveListen, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolveListen); }); return server.address().port; }
async function close(server) { if (server) await new Promise((resolveClose) => server.close(resolveClose)); }
async function localPort() { const server = createServer(); const port = await listen(server); await close(server); return port; }
function argumentsFor(args) {
  const options = { samples: 30, warmups: 5, label: "local", providerDelayMs: 25 };
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index], value = args[index + 1];
    if (!value || !["--samples", "--warmups", "--label", "--provider-delay-ms"].includes(name)) throw new Error("Use paired benchmark options.");
    const key = { "--samples": "samples", "--warmups": "warmups", "--label": "label", "--provider-delay-ms": "providerDelayMs" }[name];
    options[key] = key === "label" ? value : Number(value);
  }
  if (!Number.isSafeInteger(options.samples) || options.samples < 5 || options.samples > 200 || !Number.isSafeInteger(options.warmups) || options.warmups < 1 || options.warmups > 20 || !Number.isSafeInteger(options.providerDelayMs) || options.providerDelayMs < 0 || options.providerDelayMs > 1000 || !/^[a-zA-Z0-9_-]{1,32}$/u.test(options.label)) throw new Error("Choose bounded benchmark options.");
  return options;
}

/** Local baseline only: owns its PostgreSQL cluster, real authenticated Next
 * process and fixture provider. No production database or live credentials. */
export async function main(args = process.argv.slice(2)) {
  let database, child, providerServer, directory, report, stage = "options";
  let output = "";
  try {
    const options = argumentsFor(args);
    if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) throw new Error("Run from the repository root.");
    await readFile(resolve(".next/BUILD_ID"));
    stage = "disposable database";
    const [{ createTestDatabase }, { listingBenchmarkFixtures }, { createListingLibraryService }, { createEtsyProvider }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/listing-benchmark-fixtures.ts"), import("../lib/listings/service.ts"), import("../lib/etsy/provider.ts")]);
    database = await createTestDatabase();
    const appPort = await localPort(), origin = `http://127.0.0.1:${appPort}`, secret = randomBytes(48).toString("hex");
    const fixture = await listingBenchmarkFixtures(database, origin, secret);
    directory = await mkdtemp(join(tmpdir(), "doodlefleet-listing-benchmark-"));
    const guard = join(directory, "block-external-fetch.mjs");
    await writeFile(guard, `const original = globalThis.fetch; globalThis.fetch = async (input, init) => { const value = new URL(typeof input === 'string' || input instanceof URL ? input : input.url); if (!['127.0.0.1','localhost','[::1]'].includes(value.hostname)) { console.error('External fetch blocked in isolated listing benchmark.'); throw new Error('External traffic is disabled.'); } return original(input, init); };\n`, { mode: 0o600 });
    const environment = { ...process.env, NODE_ENV: "production", DATABASE_URL: database.connectionString, BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret, AUTH_TRUST_RAILWAY_PROXY: "false", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "", ETSY_APP_ACCESS_LEVEL: "disabled", ETSY_API_KEY: "", ETSY_SHARED_SECRET: "", R2_ACCOUNT_ID: "", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "", NEXT_TELEMETRY_DISABLED: "1", NODE_OPTIONS: "" };
    stage = "production server";
    child = spawn(process.execPath, ["--import", pathToFileURL(guard).href, resolve("node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(appPort)], { cwd: resolve("."), env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { output = (output + String(data)).slice(-1_000_000); });
    child.on("error", () => {});
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (child.exitCode !== null) throw new Error("Production server exited.");
      try { const response = await fetch(`${origin}/sign-in`, { signal: AbortSignal.timeout(2000) }); await response.body?.cancel(); if (response.ok) { ready = true; break; } } catch { /* bounded startup probe */ }
      await delay(250);
    }
    assert.ok(ready);
    stage = "normal sign-in";
    const login = await fetch(`${origin}/api/auth/sign-in/email`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email: fixture.email, password: fixture.password, callbackURL: "/dashboard" }), redirect: "manual" });
    assert.equal(login.status, 200); await login.body?.cancel();
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; "); assert.ok(cookie);
    const path = `/workspaces/${fixture.workspace.id}/listings`, requestHeaders = { cookie, accept: "text/html", "cache-control": "no-cache" };
    const ttfb = [], complete = [], sizes = []; let errors = 0;
    async function request(measure) {
      const started = performance.now();
      try {
        const response = await fetch(origin + path, { headers: requestHeaders, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(30_000) }), headersAt = performance.now();
        const html = await response.text(), ended = performance.now();
        if (!response.ok || !html.includes("Your listings") || !html.includes("1000") || !html.includes("in this library") || html.includes("NEXT_HTTP_ERROR_FALLBACK;")) throw new Error("Incomplete authenticated library response.");
        if (measure) { ttfb.push(rounded(headersAt - started)); complete.push(rounded(ended - started)); sizes.push(Buffer.byteLength(html)); }
      } catch { if (measure) errors++; else throw new Error("Warm-up did not produce the protected library."); }
    }
    stage = "warm-up"; for (let index = 0; index < options.warmups; index++) await request(false);
    stage = "repeated authenticated requests"; const observedFrom = new Date();
    for (let index = 0; index < options.samples; index++) await request(true);
    const observedUntil = new Date();
    stage = "local service segment";
    const library = createListingLibraryService({ database: database.prisma }), assessment = [];
    for (let index = 0; index < 10; index++) { const started = performance.now(); const result = await library.list(fixture.actor, fixture.workspace.id); assert.equal(result.total, 1000); assert.equal(result.records.length, 25); assessment.push(rounded(performance.now() - started)); }
    stage = "separate provider fixture";
    let providerRequests = 0;
    providerServer = createServer(async (request, response) => {
      providerRequests++; await delay(options.providerDelayMs);
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/v3/application/users/me") response.end(JSON.stringify({ user_id: 1, shop_id: 2 }));
      else if (request.url === "/v3/application/shops/2") response.end(JSON.stringify({ shop_id: 2, user_id: 1, shop_name: "Local provider fixture" }));
      else { response.statusCode = 404; response.end("{}"); }
    });
    const providerPort = await listen(providerServer), providerOrigin = `http://127.0.0.1:${providerPort}`;
    const provider = createEtsyProvider({ clientId: "local-fixture-client", sharedSecret: "local-fixture-secret", redirectUri: "https://doodlefleet.example.test/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "Local fixture only", approvedAt: "2026-12-01", approvedScopes: ["shops_r"], allowedUserIds: [], allowedEtsyUserIds: [] } }, { fetch: async (input, init) => { const url = new URL(String(input)); assert.equal(url.origin, "https://api.etsy.com"); return fetch(providerOrigin + url.pathname, init); } });
    const providerSamples = [], providerObservedFrom = new Date(); let providerErrors = 0;
    for (let index = 0; index < options.samples; index++) { const started = performance.now(); try { await provider.verify("1.fixture-only-access"); providerSamples.push(rounded(performance.now() - started)); } catch { providerErrors++; } }
    const providerObservedUntil = new Date(), version = (await database.pool.query("SHOW server_version")).rows[0].server_version;
    const blockedExternalRequests = output.split("External fetch blocked in isolated listing benchmark.").length - 1;
    const privateValues = [secret, fixture.email, fixture.password, database.connectionString, new URL(database.connectionString).password, cookie, ...cookie.split("; ").map((part) => part.slice(part.indexOf("=") + 1))].filter((value) => value.length >= 12);
    const leakedPrivateValues = privateValues.filter((value) => output.includes(value)).length;
    report = {
      format: "doodlefleet-listing-baseline-v1", label: options.label,
      scope: "local production-build baseline; pilot environment not measured",
      observedFrom: observedFrom.toISOString(), observedUntil: observedUntil.toISOString(),
      workspaceId: fixture.workspace.id, fixture: fixture.description,
      environment: {
        node: process.version,
        next: JSON.parse(await readFile(resolve("node_modules/next/package.json"), "utf8")).version,
        postgres: version, os: `${platform()} ${release()}`,
        cpu: cpus()[0]?.model ?? "unknown", logicalCPUs: availableParallelism(),
        memoryGiB: rounded(totalmem() / 1024 ** 3),
        transport: "HTTP over loopback; local PostgreSQL, no proxy or Railway",
        sharedHostLoad: "Local workstation; other process load is not reserved or controlled",
        buildId: (await readFile(resolve(".next/BUILD_ID"), "utf8")).trim(),
      },
      request: {
        path, samples: options.samples, concurrency: 1, warmups: options.warmups,
        cache: "Fresh HTTP requests; no browser/router cache; Cache-Control no-cache and fetch no-store. Production static shell may be reused; user/session/database authorization is current. Node modules, DB connections and PostgreSQL buffers warm after warm-up. OS caches not flushed.",
        ttfb: summary(ttfb), authenticatedHtmlComplete: summary(complete),
        responseBytes: { min: sizes.length ? Math.min(...sizes) : null, max: sizes.length ? Math.max(...sizes) : null },
        errors, errorRate: errors / options.samples, targetMs: 2000,
        targetComparedTo: "Complete authenticated first-page HTML stream, not the earlier static-shell TTFB",
        targetMet: complete.length === options.samples && percentile(complete, 0.95) < 2000,
      },
      serviceSegment: {
        description: "Direct current-authority library read including batched completeness assessment; same database/data, separately sampled",
        ...summary(assessment),
      },
      externalRequestsOnListingPath: blockedExternalRequests,
      separateProviderMeasurement: {
        scope: "Local deterministic HTTP fixture through the installed Etsy provider client; not live Etsy latency",
        operation: "verify identity and shop (two sequential read-only requests)",
        observedFrom: providerObservedFrom.toISOString(), observedUntil: providerObservedUntil.toISOString(),
        cache: "No response cache or TLS/DNS latency; HTTP loopback connections may be reused",
        injectedDelayPerEndpointMs: options.providerDelayMs, ...summary(providerSamples),
        samplesRequested: options.samples, requests: providerRequests,
        errors: providerErrors, errorRate: providerErrors / options.samples,
        liveProviderVerification: "Not run; requires authorised merchant credentials and pilot networking",
      },
      telemetryPrivacy: {
        capturedValues: "Numeric timings/counts, static operation labels, workspace UUID and timestamps only; no emails, credentials, title/copy, buyer data or file bytes",
        capturedPrivateValueCount: leakedPrivateValues,
      },
      cleanup: false,
    };
    assert.equal(leakedPrivateValues, 0); assert.equal(blockedExternalRequests, 0); assert.equal(errors, 0); assert.equal(providerErrors, 0);
  } catch { console.error(`The isolated listing benchmark could not finish (${stage}). No private response or credential is printed.`); process.exitCode = 1; }
  finally {
    await close(providerServer);
    if (child && child.exitCode === null) { child.kill(); await Promise.race([new Promise((resolveExit) => child.once("exit", resolveExit)), delay(5000)]); }
    await database?.close();
    if (directory) {
      const actual = await realpath(directory); if (dirname(resolve(actual)) !== resolve(tmpdir()) || !basename(actual).startsWith("doodlefleet-listing-benchmark-")) throw new Error("Refusing unexpected benchmark cleanup.");
      await rm(actual, { recursive: true, force: true });
    }
  }
  if (report) {
    report.cleanup = true;
    const destination = await mkdtemp(join(tmpdir(), "doodlefleet-listing-baseline-report-")), file = join(destination, `${report.label}.json`);
    await writeFile(file, JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
    console.log(JSON.stringify({ report: file, samples: report.request.samples, p95AuthenticatedHtmlMs: report.request.authenticatedHtmlComplete.p95Ms, p95TtfbMs: report.request.ttfb.p95Ms, errors: report.request.errors, targetMet: report.request.targetMet, providerFixtureP95Ms: report.separateProviderMeasurement.p95Ms, localBaselineOnly: true, cleanup: true }));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The isolated listing benchmark could not finish cleanup; inspect temporary local processes."); process.exitCode = 1; });
