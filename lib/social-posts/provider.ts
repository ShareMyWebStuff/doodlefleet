import "server-only";

/** Server-injected adapters must verify the intended provider account. The
 * production registry deliberately contains no unverified social integration. */
export type SocialProviderKind = "fixture" | "live";
export type SocialPublicationAuthorityContext = {
  workspaceId: string;
  actorId: string;
  channel: string;
  account: string;
  accountOwner: string;
  providerAccountId: string | null;
};
export type SocialProviderAccount = {
  accountId: string;
  accountName: string;
  canPublish: true;
  canReadOutcome: true;
};
export type SocialPublicationInput = {
  reference: string;
  workspaceId: string;
  accountId: string;
  channel: string;
  creative: { bytes: Buffer; sha256: string; contentType: "image/png" };
  copy: string;
  altText: string;
  destinationUrl: string;
  scheduledAt: string;
};
export type SocialPostReceipt = {
  id: string;
  url: string;
  publishedAt: string;
  reference: string;
  accountId: string;
  channel: string;
  creativeSha256: string;
  copy: string;
  altText: string;
  destinationUrl: string;
};
export type SocialPostLookup = {
  reference: string;
  accountId: string;
  channel: string;
  expected: { creativeSha256: string; copy: string; altText: string; destinationUrl: string };
};
export type SocialPostLookupResult =
  | { outcome: "found"; post: SocialPostReceipt }
  | { outcome: "not_found" | "unknown" };

export interface SocialPublicationProvider {
  readonly key: string;
  readonly kind: SocialProviderKind;
  supports(channel: string): boolean;
  authorize(context: SocialPublicationAuthorityContext): Promise<SocialProviderAccount>;
  createPost(input: SocialPublicationInput): Promise<SocialPostReceipt>;
  findPost(input: SocialPostLookup): Promise<SocialPostLookupResult>;
}

/** An adapter may report a rejected request only when it can prove that no post
 * was accepted. Everything else is an unknown outbound outcome. Raw provider
 * exceptions and response bodies are never used as application status text. */
export class SocialProviderError extends Error {
  constructor(readonly kind: "rejected" | "temporary_before_send" | "unknown", readonly safeCode = "provider_failure") {
    super(kind === "rejected" ? "The provider confirmed that no post was created." : kind === "temporary_before_send" ? "The provider could not complete its preflight check." : "The provider outcome needs reconciliation.");
    this.name = "SocialProviderError";
  }
}

function safeIdentity(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 500 && !/[\u0000-\u0020\u007f]/u.test(value); }
function safeUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.hash; }
  catch { return false; }
}

export function socialReceiptMatches(receipt: SocialPostReceipt, expected: SocialPostLookup): boolean {
  const at = typeof receipt?.publishedAt === "string" ? new Date(receipt.publishedAt) : null;
  return Boolean(receipt && safeIdentity(receipt.id) && safeUrl(receipt.url) && at && Number.isFinite(at.getTime()) && receipt.reference === expected.reference && receipt.accountId === expected.accountId && receipt.channel === expected.channel && receipt.creativeSha256 === expected.expected.creativeSha256 && receipt.copy === expected.expected.copy && receipt.altText === expected.expected.altText && receipt.destinationUrl === expected.expected.destinationUrl);
}

/** A deployment must supply a separately reviewed live adapter and its own
 * credential/account authorization. Environment variables cannot enable the
 * verification fixture or turn its receipts into live evidence. */
export function configuredSocialPublicationProviders(): SocialPublicationProvider[] { return []; }
