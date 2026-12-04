import { createRequire } from "node:module";
const actual = createRequire(import.meta.url)("next/server");
export const NextRequest = actual.NextRequest;
export const NextResponse = actual.NextResponse;
export const ImageResponse = actual.ImageResponse;
export const userAgentFromString = actual.userAgentFromString;
export const userAgent = actual.userAgent;
export const URLPattern = actual.URLPattern;
export const after = actual.after;
// In-process HTTP tests have no Next request AsyncLocalStorage. Production
// browser verification exercises the real request-bound connection() call.
export async function connection() {}
