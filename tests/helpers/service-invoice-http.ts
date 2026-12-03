import assert from "node:assert/strict";
import { SERVICE_INVOICE_FIXTURE_ORIGIN, type ServiceInvoiceFixtureIdentity } from "./service-invoice-fixtures";

type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
/** The production handlers retain real Better Auth sessions, origin checks,
 * request parsers and authority checks. Only the invoice clock is injected. */
export function serviceInvoiceFixtureHttp(actor: ServiceInvoiceFixtureIdentity, baseURL = SERVICE_INVOICE_FIXTURE_ORIGIN) {
  let requests = 0;
  async function response(route: string, method = "GET", params: Params = {}, body?: unknown, person: ServiceInvoiceFixtureIdentity | null = actor, origin = baseURL) {
    const template = "/api/service-invoices" + (route ? "/" + route : ""), path = template.replace(/\[([^\]]+)\]/gu, (_, key: string) => params[key] ?? "");
    const handlers = await import(new URL("../../app/api/service-invoices/" + (route ? route + "/" : "") + "route.ts", import.meta.url).href) as Record<string, Handler>;
    assert.equal(typeof handlers[method], "function", `Use the supported ${method} invoice entry point.`);
    requests++;
    return handlers[method](new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  }
  async function call<T>(route: string, method = "GET", params: Params = {}, body?: unknown, person = actor): Promise<T> {
    const result = await response(route, method, params, body, person);
    assert.equal(result.status, 200, `${method} invoice handler: ${JSON.stringify(await result.clone().json())}`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u);
    return result.json() as Promise<T>;
  }
  return { call, response, count: () => requests };
}
