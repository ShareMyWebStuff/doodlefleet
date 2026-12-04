import assert from "node:assert/strict";
import type { ListingEditorIdentity } from "./listing-editor-fixtures";
type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
/** Runtime injection changes only the provider and disposable database.
 * The real authenticated route, origin, JSON parser and workspace guard run. */
export function seoReviewHttp(actor: ListingEditorIdentity, workspaceId: string, listingId: string, baseURL: string) {
  let count = 0;
  async function response(action = "", method = "GET", body?: unknown, person: ListingEditorIdentity | null = actor, extra: Params = {}, origin = baseURL) {
    const route = "workspaces/[workspaceId]/listing-library/[listingId]/seo" + (action ? "/" + action : ""), params = { workspaceId, listingId, ...extra };
    const path = "/api/" + route.replace(/\[([^\]]+)\]/gu, (_, key: string) => params[key as keyof typeof params] ?? "");
    const handlers = await import(new URL("../../app/api/" + route + "/route.ts", import.meta.url).href) as Record<string, Handler>;
    assert.equal(typeof handlers[method], "function"); count++;
    return handlers[method](new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  }
  async function call<T>(action = "", method = "GET", body?: unknown, person = actor, extra: Params = {}): Promise<T> {
    const result = await response(action, method, body, person, extra);
    assert.ok(result.status >= 200 && result.status < 300, `SEO ${method} handler: ${JSON.stringify(await result.clone().json())}`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u);
    return result.json() as Promise<T>;
  }
  return { call, response, count: () => count };
}
