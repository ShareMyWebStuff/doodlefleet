import "server-only";
import { createHash } from "node:crypto";
import { Resend } from "resend";

export type MarketingEmailPayload = { from: string; to: string; subject: string; text: string };
export type MarketingEmailSendInput = { reference: string; idempotencyKey: string; payloadHash: string; payload: MarketingEmailPayload };
export type MarketingEmailReceipt = { messageId: string; reference: string; payloadHash: string; acceptedAt: string; providerStatus: "accepted" | "delivered" | "bounced" | "suppressed" | "failed" };
export type MarketingEmailLookup = { reference: string; payloadHash: string; payload: MarketingEmailPayload; providerMessageId?: string | null };
export type MarketingEmailLookupResult = { outcome: "found"; receipt: MarketingEmailReceipt } | { outcome: "not_found" | "unknown" };
export interface MarketingEmailProvider {
  readonly key: string;
  readonly kind: "fixture" | "live";
  /** Internal credential/account binding. Store only in encrypted payloads;
   * never expose this fingerprint in audit or browser responses. */
  readonly scopeFingerprint: string;
  readonly idempotencyWindowMs: number;
  send(input: MarketingEmailSendInput): Promise<MarketingEmailReceipt>;
  find(input: MarketingEmailLookup): Promise<MarketingEmailLookupResult>;
}
export class MarketingEmailProviderError extends Error {
  constructor(readonly kind: "rejected" | "temporary_before_send" | "unknown", readonly safeCode = "provider_failure") {
    super(kind === "rejected" ? "The email provider confirmed that no message was accepted." : kind === "temporary_before_send" ? "The email provider could not complete a preflight check." : "The marketing email outcome needs reconciliation.");
    this.name = "MarketingEmailProviderError";
  }
}
export function marketingEmailReceiptMatches(receipt: MarketingEmailReceipt, expected: Pick<MarketingEmailLookup, "reference" | "payloadHash">) {
  const acceptedAt = receipt && typeof receipt.acceptedAt === "string" ? new Date(receipt.acceptedAt) : null;
  return Boolean(receipt && typeof receipt.messageId === "string" && receipt.messageId.length > 0 && receipt.messageId.length <= 500 && !/[\u0000-\u0020\u007f]/u.test(receipt.messageId) && receipt.reference === expected.reference && receipt.payloadHash === expected.payloadHash && acceptedAt && Number.isFinite(acceptedAt.getTime()) && ["accepted", "delivered", "bounced", "suppressed", "failed"].includes(receipt.providerStatus));
}

const rejected = new Set(["invalid_idempotency_key", "validation_error", "missing_api_key", "restricted_api_key", "invalid_api_key", "not_found", "method_not_allowed", "invalid_attachment", "invalid_from_address", "invalid_access", "invalid_parameter", "invalid_region", "missing_required_field", "monthly_quota_exceeded", "daily_quota_exceeded", "security_error"]);
/** Official Resend idempotency is scoped to the same key and payload for 24h.
 * Use a conservative 23h recovery window. Beyond it an uncertain request is
 * held; the worker never blindly sends it again.
 * https://resend.com/changelog/idempotency-keys */
export function createResendMarketingEmailProvider(configuration: { apiKey: string; now?: () => Date }): MarketingEmailProvider {
  if (!configuration.apiKey.trim()) throw new Error("Configure a marketing email provider before sending.");
  const resend = new Resend(configuration.apiKey);
  // The SDK reads RESEND_DEBUG globally. Disable its per-instance diagnostic
  // flag, as raw response bodies include addresses and private message content.
  Object.defineProperty(resend, "debug", { value: false });
  return {
    key: "resend", kind: "live", scopeFingerprint: createHash("sha256").update(configuration.apiKey).digest("hex"), idempotencyWindowMs: 23 * 3_600_000,
    async send(input) {
      try {
        const result = await resend.emails.send({ ...input.payload, tags: [{ name: "pp_marketing_delivery", value: input.reference }, { name: "pp_payload_hash", value: input.payloadHash }] }, { idempotencyKey: input.idempotencyKey, signal: AbortSignal.timeout(25_000) });
        if (result.error) throw new MarketingEmailProviderError(rejected.has(result.error.name) && !(result.error.statusCode !== null && (result.error.statusCode >= 500 || result.error.statusCode === 429)) ? "rejected" : "unknown");
        if (!result.data?.id) throw new MarketingEmailProviderError("unknown");
        return { messageId: result.data.id, reference: input.reference, payloadHash: input.payloadHash, acceptedAt: (configuration.now?.() ?? new Date()).toISOString(), providerStatus: "accepted" };
      } catch (error) { if (error instanceof MarketingEmailProviderError) throw error; throw new MarketingEmailProviderError("unknown"); }
    },
    async find(input) {
      // Resend does not document lookup by idempotency key. The list endpoint
      // is account-wide and is deliberately not searched by recipient address.
      if (!input.providerMessageId) return { outcome: "unknown" };
      try {
        const result = await resend.emails.get(input.providerMessageId, { signal: AbortSignal.timeout(25_000) });
        if (result.error || !result.data) return { outcome: "unknown" };
        const mail = result.data;
        if (mail.id !== input.providerMessageId || mail.from !== input.payload.from || mail.to.length !== 1 || mail.to[0] !== input.payload.to || mail.subject !== input.payload.subject || mail.text !== input.payload.text || !mail.tags?.some(tag => tag.name === "pp_marketing_delivery" && tag.value === input.reference) || !mail.tags.some(tag => tag.name === "pp_payload_hash" && tag.value === input.payloadHash)) return { outcome: "unknown" };
        const providerStatus = mail.last_event === "delivered" ? "delivered" : ["bounced", "suppressed", "failed"].includes(mail.last_event) ? mail.last_event as "bounced" | "suppressed" | "failed" : "accepted";
        return { outcome: "found", receipt: { messageId: mail.id, reference: input.reference, payloadHash: input.payloadHash, acceptedAt: mail.created_at, providerStatus } };
      } catch { return { outcome: "unknown" }; }
    },
  };
}
export function configuredMarketingEmailProviders(): MarketingEmailProvider[] {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  return apiKey ? [createResendMarketingEmailProvider({ apiKey })] : [];
}
