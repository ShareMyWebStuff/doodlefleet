import "server-only";
import { workspaceApiError } from "@/lib/workspaces/http";
import { privateJson } from "@/lib/data/http";
import { StorefrontProviderError } from "./provider";
import { StorefrontCredentialError } from "./crypto";
export function storefrontPilotApiError(error: unknown) {
  if (error instanceof StorefrontCredentialError) return privateJson({ error: "Read-only store credentials are unavailable. Check the server encryption configuration or reconnect this exact store." }, 503);
  if (error instanceof StorefrontProviderError) {
    const outcomes = {
      configuration: { status: 400, error: "Configure a valid authorised myshopify.com store and server-side read token." },
      permission: { status: 403, error: "Shopify could not verify the store's current read permission. Check its installed app, scopes and token." },
      transient: { status: 503, error: "The Shopify read could not complete. Retry verification without repeating a purchase or fulfilment." },
      incomplete: { status: 409, error: "The order result is incomplete. Check the exact order and all its lines before accepting this evidence." },
      invalid_response: { status: 409, error: "Shopify did not return safe, exact pilot evidence. Recheck the original store and order reference." },
    } as const;
    const outcome = outcomes[error.kind];
    return privateJson({ error: outcome.error }, outcome.status);
  }
  return workspaceApiError(error);
}
