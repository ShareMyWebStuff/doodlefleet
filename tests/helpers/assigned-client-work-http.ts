import assert from "node:assert/strict";
import { ASSIGNED_WORK_FIXTURE_ORIGIN, type AssignedWorkIdentity } from "./assigned-client-work-fixtures";

type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
/** Production route guards and parsers remain active; the isolated clock and
 * private proof storage are the only injected runtimes. */
export function assignedWorkFixtureHttp(actor: AssignedWorkIdentity, baseURL = ASSIGNED_WORK_FIXTURE_ORIGIN) {
  let requests = 0;
  async function response(route: string, method = "GET", params: Params = {}, body?: unknown, person: AssignedWorkIdentity | null = actor, query = "", origin = baseURL) {
    const path = "/api/" + route.replace(/\[([^\]]+)\]/gu, (_, key: string) => params[key] ?? "") + query;
    const handlers = await import(new URL("../../app/api/" + route + "/route.ts", import.meta.url).href) as Record<string, Handler>;
    assert.equal(typeof handlers[method], "function", `Use a supported ${method} application entry point.`); requests++;
    return handlers[method](new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  }
  async function call<T>(route: string, method = "GET", params: Params = {}, body?: unknown, person = actor, query = ""): Promise<T> {
    const result = await response(route, method, params, body, person, query);
    assert.ok(result.status >= 200 && result.status < 300, `${method} application handler: ${JSON.stringify(await result.clone().json())}`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u);
    return result.json() as Promise<T>;
  }
  return { call, response, count: () => requests };
}
