import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { SupplierConnectionIdentity } from "./supplier-connection-fixtures";
type Route = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;
/** Only the disposable service/storage adapter is replaced. Authentication,
 * origin validation, parsers and route response allowlists stay unchanged. */
export function portfolioHttp(baseURL: string, workspaceId: string, defaultActor: SupplierConnectionIdentity) {
  async function response(path: string, method = "GET", body?: unknown, actor: SupplierConnectionIdentity | null = defaultActor, parameters: Record<string, string> = {}, query: Record<string, string> = {}) {
    const handlers = await import(pathToFileURL(resolve("app/api", path, "route.ts")).href) as Route;
    const values = { workspaceId, ...parameters } as Record<string,string>, pathname = "/api/" + path.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(values[key] ?? ""));
    const url = new URL(pathname, baseURL); for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const read = method === "GET" || method === "HEAD";
    const request = new Request(url, { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(read ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(typeof handlers[method], "function", `Use the actual ${method} portfolio entry point.`);
    return handlers[method](request, { params: Promise.resolve(values) });
  }
  async function json<T>(path: string, method = "GET", body?: unknown, actor: SupplierConnectionIdentity | null = defaultActor, parameters: Record<string, string> = {}, expected = 200, query: Record<string, string> = {}) {
    const result = await response(path, method, body, actor, parameters, query);
    assert.equal(result.status, expected, `Expected scoped portfolio ${method} outcome for ${path}; private body omitted.`);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/iu);
    return result.json() as Promise<T>;
  }
  return { response, json };
}
export const portfolioRoute = "workspaces/[workspaceId]/portfolio";
