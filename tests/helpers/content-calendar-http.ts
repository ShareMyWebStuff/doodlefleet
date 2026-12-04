import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { SupplierConnectionIdentity } from "./supplier-connection-fixtures";

type Route = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;
export function contentCalendarHttp(baseURL: string, workspaceId: string, defaultActor: SupplierConnectionIdentity) {
  async function response(path: string, method = "GET", body?: unknown, actor: SupplierConnectionIdentity | null = defaultActor, parameters: Record<string, string> = {}) {
    const handlers = await import(pathToFileURL(resolve("app/api", path, "route.ts")).href) as Route;
    const values = { workspaceId, ...parameters }, pathname = "/api/" + path.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(values[key as keyof typeof values] ?? ""));
    const read = method === "GET" || method === "HEAD";
    const request = new Request(new URL(pathname, baseURL), { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(read ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(typeof handlers[method], "function", `Use the actual ${method} content-calendar entry point.`);
    return handlers[method](request, { params: Promise.resolve(values) });
  }
  async function json<T>(path: string, method = "GET", body?: unknown, actor: SupplierConnectionIdentity | null = defaultActor, parameters: Record<string, string> = {}, expected = 200) {
    const result = await response(path, method, body, actor, parameters);
    assert.equal(result.status, expected, `Expected scoped content-calendar ${method} outcome for ${path}; private body omitted.`);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/iu);
    return result.json() as Promise<T>;
  }
  return { response, json };
}
export const calendarRoute = "workspaces/[workspaceId]/content-calendar";
export const campaignRoute = calendarRoute + "/[campaignId]";
export const entryRoute = calendarRoute + "/entries/[entryId]";
export const creativeRoute = entryRoute + "/revisions/[revisionNumber]/creative";
