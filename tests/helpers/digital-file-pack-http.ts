import assert from "node:assert/strict";
import type { ListingEditorIdentity } from "./listing-editor-fixtures";
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
export const packRoute = "workspaces/[workspaceId]/listing-library/[listingId]/digital-files";
export const digitalOrderRoute = "workspaces/[workspaceId]/orders/[orderId]/digital-files";
export const digitalHandoffRoute = "workspaces/[workspaceId]/orders/[orderId]/lines/[lineId]/digital-files/handoff";
export function digitalPackHttp(actor: ListingEditorIdentity, workspaceId: string, baseURL: string) {
  let count = 0;
  async function response(route: string, method = "GET", body?: unknown, person: ListingEditorIdentity | null = actor, params: Record<string, string> = {}, origin = baseURL) {
    const values: Record<string, string> = { workspaceId, ...params }, path = "/api/" + route.replace(/\[([^\]]+)\]/gu, (_match, key: string) => values[key] ?? "");
    const handlers = await import(new URL("../../app/api/" + route + "/route.ts", import.meta.url).href) as Record<string, Handler>; assert.equal(typeof handlers[method], "function"); count++;
    return handlers[method](new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(values) });
  }
  async function call<T>(route: string, method = "GET", body?: unknown, person = actor, params: Record<string, string> = {}): Promise<T> {
    const result = await response(route, method, body, person, params); assert.ok(result.status >= 200 && result.status < 300, `Digital file-pack ${method} handler: ${JSON.stringify(await result.clone().json())}`); assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u); return result.json() as Promise<T>;
  }
  return { call, response, count: () => count };
}
