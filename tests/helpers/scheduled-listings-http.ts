import assert from "node:assert/strict";
import type { ListingEditorIdentity } from "./listing-editor-fixtures";

type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
/** Runs production authentication, origin checks, parsers and handlers. The
 * server runtime alone injects the isolated database and fixture Etsy bytes. */
export function scheduledListingHttp(actor: ListingEditorIdentity, workspaceId: string, baseURL: string) {
  let count = 0;
  async function response(route: string, method = "GET", body?: unknown, person: ListingEditorIdentity | null = actor, extra: Params = {}, origin = baseURL) {
    const params = { workspaceId, ...extra }, path = "/api/" + route.replace(/\[([^\]]+)\]/gu, (_, key: string) => params[key as keyof typeof params] ?? "");
    const handlers = await import(new URL("../../app/api/" + route + "/route.ts", import.meta.url).href) as Record<string, Handler>;
    assert.equal(typeof handlers[method], "function"); count++;
    return handlers[method](new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  }
  async function call<T>(route: string, method = "GET", body?: unknown, person = actor, params: Params = {}): Promise<T> {
    const result = await response(route, method, body, person, params);
    assert.ok(result.status >= 200 && result.status < 300, `Scheduled listing ${method} handler: ${JSON.stringify(await result.clone().json())}`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u);
    return result.json() as Promise<T>;
  }
  return { call, response, count: () => count };
}
export const scheduledListingRoute = "workspaces/[workspaceId]/listing-library/[listingId]/schedule";
export const scheduledUpdateRoute = "workspaces/[workspaceId]/scheduled-updates";
