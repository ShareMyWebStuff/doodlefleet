import "server-only";

import { privateJson } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";

export function artworkApiError(error: unknown) { return workspaceApiError(error); }
export function artworkJson(data: unknown, status = 200) {
  const response = privateJson(data, status);
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
export function artworkFileResponse(file: { bytes: Buffer; filename: string; contentType: string; sha256: string }, download: boolean) {
  const fallback = file.filename.replace(/[^a-zA-Z0-9._-]/gu, "_").slice(0, 160) || "artwork";
  const encoded = encodeURIComponent(file.filename).replace(/['()*]/gu, (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase());
  return new Response(new Uint8Array(file.bytes), { headers: {
    "Content-Type": file.contentType,
    "Content-Length": String(file.bytes.byteLength),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    Vary: "Cookie",
  } });
}
