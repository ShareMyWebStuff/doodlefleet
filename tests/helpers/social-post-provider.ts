import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SocialProviderError, type SocialPublicationProvider, type SocialPublicationAuthorityContext, type SocialPublicationInput, type SocialPostLookup, type SocialPostReceipt } from "../../lib/social-posts/provider";

type Failure = "lost_response" | "temporary_before_send" | "rejected" | "unknown_exception" | null;
/** In-memory publication transport only. It cannot be selected by deployment
 * environment variables and does not contact a social service. */
export function fixtureSocialPostProvider(options: { workspaceId: string; now: () => Date; key?: string }) {
  const posts = new Map<string, SocialPostReceipt>(), inputs = new Map<string, SocialPublicationInput>();
  const calls: { operation: "authorize" | "create" | "find"; reference?: string; accountId?: string; channel?: string }[] = [];
  let failure: Failure = null, unknownLookup = false, denyAuthorization = false;
  const accountId = (channel: string, account: string) => "fixture-" + channel + "-" + createHash("sha256").update(options.workspaceId + ":" + account).digest("hex").slice(0, 12);
  const provider: SocialPublicationProvider = {
    key: options.key ?? "fixture-social", kind: "fixture",
    supports: (channel) => ["pinterest", "instagram", "facebook"].includes(channel),
    async authorize(context: SocialPublicationAuthorityContext) {
      calls.push({ operation: "authorize", channel: context.channel });
      const expected = accountId(context.channel, context.account);
      if (denyAuthorization || context.workspaceId !== options.workspaceId || !provider.supports(context.channel) || !context.account || !context.accountOwner || (context.providerAccountId !== null && context.providerAccountId !== expected)) throw new SocialProviderError("rejected", "fixture_account_not_authorised");
      return { accountId: expected, accountName: context.account, canPublish: true, canReadOutcome: true };
    },
    async createPost(input: SocialPublicationInput) {
      calls.push({ operation: "create", reference: input.reference, accountId: input.accountId, channel: input.channel });
      assert.equal(input.workspaceId, options.workspaceId); assert.equal(createHash("sha256").update(input.creative.bytes).digest("hex"), input.creative.sha256);
      const currentFailure = failure; failure = null;
      if (currentFailure === "temporary_before_send" || currentFailure === "rejected") throw new SocialProviderError(currentFailure, "fixture_confirmed_no_post");
      if (currentFailure === "unknown_exception") throw new Error("fixture-private-token-and-provider-body-must-not-be-logged");
      let receipt = posts.get(input.reference);
      if (!receipt) {
        const sequence = posts.size + 1, id = String(900000000 + sequence);
        const url = input.channel === "pinterest" ? `https://www.pinterest.com/pin/${id}/` : input.channel === "instagram" ? `https://www.instagram.com/p/PP052_${sequence}/` : `https://www.facebook.com/${input.accountId}/posts/${id}`;
        receipt = { id, url, publishedAt: options.now().toISOString(), reference: input.reference, accountId: input.accountId, channel: input.channel, creativeSha256: input.creative.sha256, copy: input.copy, altText: input.altText, destinationUrl: input.destinationUrl };
        posts.set(input.reference, receipt); inputs.set(input.reference, { ...input, creative: { ...input.creative, bytes: Buffer.from(input.creative.bytes) } });
      }
      if (currentFailure === "lost_response") throw new SocialProviderError("unknown", "fixture_response_lost");
      return { ...receipt };
    },
    async findPost(input: SocialPostLookup) {
      calls.push({ operation: "find", reference: input.reference, accountId: input.accountId, channel: input.channel });
      if (unknownLookup) return { outcome: "unknown" };
      const post = posts.get(input.reference);
      return post && post.accountId === input.accountId && post.channel === input.channel ? { outcome: "found", post: { ...post } } : { outcome: "not_found" };
    },
  };
  return { provider, posts, inputs, calls, accountId,
    failNext(mode: Exclude<Failure, null>) { failure = mode; },
    setUnknownLookup(value: boolean) { unknownLookup = value; },
    setAuthorised(value: boolean) { denyAuthorization = !value; },
    createCalls() { return calls.filter((call) => call.operation === "create").length; },
    lookupCalls() { return calls.filter((call) => call.operation === "find").length; },
  };
}
