import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ServiceInvoiceFixtureIdentity } from "./service-invoice-fixtures";

type Route = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;
export const paidCampaignRoute = "workspaces/[workspaceId]/paid-campaigns";
export const paidCampaignDetailRoute = paidCampaignRoute + "/[campaignId]";
export function paidCampaignHttp(baseURL: string, workspaceId: string, defaultActor: ServiceInvoiceFixtureIdentity) {
  async function response(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}, search: Record<string, string> = {}) {
    const handlers = await import(pathToFileURL(resolve("app/api", path, "route.ts")).href) as Route;
    const values: Record<string, string> = { workspaceId, ...parameters }, pathname = "/api/" + path.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(values[key] ?? "")), url = new URL(pathname, baseURL), read = method === "GET" || method === "HEAD";
    for (const [key, value] of Object.entries(search)) url.searchParams.set(key, value);
    const request = new Request(url, { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(read ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); assert.equal(typeof handlers[method], "function", `Use the actual ${method} paid-campaign entry point.`); return handlers[method](request, { params: Promise.resolve(values) });
  }
  async function json<T>(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}, expected = 200, search: Record<string, string> = {}) {
    const result = await response(path, method, body, actor, parameters, search); assert.equal(result.status, expected, `Expected scoped paid-campaign ${method} outcome for ${path}; private response body omitted.`); assert.match(result.headers.get("cache-control") ?? "", /no-store/iu); return result.json() as Promise<T>;
  }
  return { response, json };
}
