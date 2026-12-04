import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { SeoAiInput } from "../../lib/seo-review/provider";
import { seoFixtureCopy, type SeoFixtureMode } from "./seo-review-provider";

/** Loopback-only Responses fixture for the production Next browser journey.
 * It never proxies a request and never logs credentials or model input. */
export async function createSeoHttpProviderFixture() {
  const key = "fixture-local-seo-provider-key", model = "fixture-copy";
  let mode: SeoFixtureMode = "valid", requests = 0;
  const fields: string[][] = [];
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.method, "POST"); assert.equal(request.url, "/v1/responses");
      assert.equal(request.headers.authorization, `Bearer ${key}`);
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of request) { const data = Buffer.from(chunk); size += data.length; if (size > 131072) throw new Error("Bounded fixture request required"); chunks.push(data); }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      assert.equal(body.model, model); assert.equal(body.store, false); assert.equal(body.stream, false);
      const input = JSON.parse(body.input[0].content) as SeoAiInput;
      requests++; fields.push([...input.fields]);
      if (mode === "unavailable") { response.writeHead(503, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: { message: "Fixture service unavailable" } })); return; }
      if (mode === "timeout") { await new Promise((done) => setTimeout(done, 1000)); }
      const copy = seoFixtureCopy(input, mode);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(copy) }] }] }));
    } catch { response.writeHead(400, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: { message: "The local fixture rejected its provider contract." } })); }
  });
  await new Promise<void>((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
  const port = (server.address() as AddressInfo).port;
  return { key, model, baseURL: `http://127.0.0.1:${port}/v1`, calls: () => requests, fields, setMode(value: SeoFixtureMode) { mode = value; }, async close() { server.closeAllConnections(); await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done())); } };
}
