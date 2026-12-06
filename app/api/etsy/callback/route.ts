import { requireSession } from "@/lib/auth/session";
import { authOrigin } from "@/lib/env";
import { privateJson } from "@/lib/data/http";
import { etsyApiError, etsyConnectionPath } from "@/lib/etsy/http";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";

const ETSY_AUTHORIZATION_ISSUER = "https://openapi.etsy.com";

function privateCallback(response: Response) {
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export async function GET(request: Request) {
  try {
    const session = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    if ([...query.keys()].some((key) => !["state", "code", "error", "error_description", "error_uri", "iss"].includes(key)) || ["state", "code", "error", "iss"].some((key) => query.getAll(key).length > 1) || (query.has("iss") && query.get("iss") !== ETSY_AUTHORIZATION_ISSUER) || !query.get("state") || Boolean(query.get("code")) === Boolean(query.get("error"))) {
      return privateCallback(privateJson({ error: "This Etsy callback is incomplete. Return to the shop's Connections screen and start a new consent attempt." }, 400));
    }
    const result = await getEtsyConnectionService().callback(session.user, session.session.id, { state: query.get("state")!, ...(query.has("code") ? { code: query.get("code")! } : {}), ...(query.has("error") ? { error: query.get("error")! } : {}) });
    const destination = new URL(etsyConnectionPath(result.workspaceId, result.shopId), authOrigin());
    destination.searchParams.set("result", result.outcome === "confirmation_required" ? "confirmation_required" : "failed");
    return new Response(null, { status: 303, headers: { Location: destination.href, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) { return privateCallback(etsyApiError(error)); }
}
