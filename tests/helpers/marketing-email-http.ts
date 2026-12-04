import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ServiceInvoiceFixtureIdentity } from "./service-invoice-fixtures";

type Route = Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>;
export const emailAudienceRoute = "workspaces/[workspaceId]/email-audience";
export const emailAudienceDetailRoute = emailAudienceRoute + "/[audienceId]";
export const emailCampaignRoute = "workspaces/[workspaceId]/email-campaigns";
export const emailCampaignDetailRoute = emailCampaignRoute + "/[campaignId]";
export const publicEmailAudienceRoute = "email/audiences/[audienceId]";
export function marketingEmailHttp(baseURL: string, workspaceId: string, defaultActor: ServiceInvoiceFixtureIdentity) {
  async function response(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}) {
    const handlers = await import(pathToFileURL(resolve("app/api", path, "route.ts")).href) as Route;
    const values: Record<string, string> = { workspaceId, ...parameters }, pathname = "/api/" + path.replace(/\[([^\]]+)\]/gu, (_, key: string) => encodeURIComponent(values[key] ?? "")), read = method === "GET" || method === "HEAD";
    const request = new Request(new URL(pathname, baseURL), { method, headers: { ...(actor ? { cookie: actor.cookie } : {}), ...(read ? {} : { origin: baseURL, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(typeof handlers[method], "function", `Use the actual ${method} marketing-email entry point.`);
    return handlers[method](request, { params: Promise.resolve(values) });
  }
  async function json<T>(path: string, method = "GET", body?: unknown, actor: ServiceInvoiceFixtureIdentity | null = defaultActor, parameters: Record<string, string> = {}, expected = 200) {
    const result = await response(path, method, body, actor, parameters);
    assert.equal(result.status, expected, `Expected scoped marketing-email ${method} outcome for ${path}; personal response body omitted.`); assert.match(result.headers.get("cache-control") ?? "", /no-store/iu);
    return result.json() as Promise<T>;
  }
  return { response, json };
}
