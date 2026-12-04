import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ServiceInvoiceFixtureIdentity } from "./service-invoice-fixtures";

type Route = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;
/** Real authenticated handlers, explicit merchant context, normal CSRF checks.
 * The loader swaps only the disposable service, never the route/auth logic. */
export function performanceReviewHttp(baseURL: string, workspaceId: string, defaultActor: ServiceInvoiceFixtureIdentity) {
  async function response(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}, query: Record<string, string> = {}) {
    const route = await import(pathToFileURL(resolve("app/api", path, "route.ts")).href) as Route;
    const values: Record<string, string> = { workspaceId, ...parameters }, pathname = "/api/" + path.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(values[key] ?? ""));
    const url = new URL(pathname, baseURL); for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const request = new Request(url, { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(method === "GET" ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(typeof route[method], "function", "Requested fixture route method exists.");
    return route[method](request, { params: Promise.resolve(values) });
  }
  async function json<T>(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}, expected = 200, query: Record<string, string> = {}) {
    const result = await response(path, method, body, actor, parameters, query);
    assert.equal(result.status, expected, `Expected scoped monthly-review API outcome for ${method} ${path}; private body omitted.`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/iu);
    return result.json() as Promise<T>;
  }
  return { response, json };
}

export const performanceReviewRoute = "workspaces/[workspaceId]/performance-reviews";
