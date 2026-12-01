import "server-only";

import { AccessDeniedError } from "@/lib/auth/access-policy";
import { authErrorResponse } from "@/lib/auth/session";
import { ResourceError } from "@/lib/data/resources";
import { authOrigin } from "@/lib/env";

export function privateJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function requireSameOrigin(request: Request) {
  const expected = authOrigin();
  if (request.headers.get("origin") !== expected) {
    throw new ResourceError("A same-origin request is required.", 403);
  }
}

export async function readJson(request: Request, maximumBytes = 16_384) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ResourceError("Use application/json for this request.", 415);
  }
  // Bound request bodies independently of Server Actions; larger documents
  // can opt into a specific limit while metadata endpoints keep the default.
  const reader = request.body?.getReader();
  if (!reader) throw new ResourceError("Provide valid JSON.", 400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximumBytes) {
        await reader.cancel();
        throw new ResourceError("Request body is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new ResourceError("Provide valid JSON.", 400);
  }
}

export function sellerApiError(error: unknown): Response {
  if (error instanceof ResourceError || error instanceof AccessDeniedError) {
    return privateJson({ error: error.message }, error.status);
  }
  return authErrorResponse(error);
}
