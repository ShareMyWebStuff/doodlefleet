import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ServiceInvoiceFixtureIdentity } from "./service-invoice-fixtures";

type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
export const workloadRoute = "service-workload/[engagementId]";
/** Actual route handlers retain sessions, origin checks and permission checks.
 * No private response body is included in an assertion failure. */
export function serviceWorkloadHttp(baseURL: string, defaultActor: ServiceInvoiceFixtureIdentity) {
  let requests = 0;
  async function response(route: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, params: Params = {}, search: Record<string, string> = {}, origin = baseURL) {
    const handlers = await import(pathToFileURL(resolve("app/api", route, "route.ts")).href) as Record<string, Handler>;
    const url = new URL("/api/" + route.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(params[key] ?? "")), baseURL);
    for (const [key, value] of Object.entries(search)) url.searchParams.set(key, value);
    const read = method === "GET" || method === "HEAD";
    assert.equal(typeof handlers[method], "function", `Use the actual ${method} workload entry point.`); requests++;
    return handlers[method](new Request(url, { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(read ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  }
  async function json<T>(route: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, params: Params = {}, expected = 200, search: Record<string, string> = {}) {
    const result = await response(route, method, body, actor, params, search);
    assert.equal(result.status, expected, `${method} workload handler ${route}; private body omitted.`);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/u);
    return result.json() as Promise<T>;
  }
  return { response, json, count: () => requests };
}
