import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthEmail } from "../../lib/auth/config";
import { createMarketingEmailCrypto } from "../../lib/marketing-email/crypto";
import { createMarketingEmailService } from "../../lib/marketing-email/service";
import { createMarketingEmailWorker } from "../../lib/marketing-email/worker";
import type { EmailAudienceDetail, EmailCampaignDetail, EmailPurpose, PublicEmailAudience } from "../../lib/marketing-email/policy";
import { createMarketingEmailFixtureBase } from "./marketing-email-base";
import { emailAudienceDetailRoute, emailAudienceRoute, emailCampaignDetailRoute, emailCampaignRoute, marketingEmailHttp, publicEmailAudienceRoute } from "./marketing-email-http";
import { fixtureMarketingEmailProvider } from "./marketing-email-provider";
import { setFixtureMarketingEmailService } from "./marketing-email-runtime";

export const marketingEmailAddresses = { reader: "collection-reader@example.test", withdrawn: "withdrawn-reader@example.test", buyer: "etsy-buyer-without-optin@example.test" };
export function marketingEmailToken(url: string) { const token = new URLSearchParams(new URL(url).hash.slice(1)).get("token"); assert.ok(token); return token; }
export function marketingEmailLinks(message: AuthEmail) { const urls = [...message.text.matchAll(/https?:\/\/\S+/gu)].map((match) => new URL(match[0])); const confirmation = urls.find((url) => url.pathname === "/email/confirm"), unsubscribe = urls.filter((url) => url.pathname === "/email/unsubscribe"); assert.ok(confirmation); assert.ok(unsubscribe.length); return { confirmation: marketingEmailToken(confirmation.href), unsubscribe: unsubscribe.map((url) => marketingEmailToken(url.href)) }; }

export async function createMarketingEmailFixture(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createMarketingEmailFixtureBase(options);
  try {
    const encryptionKey = randomBytes(32).toString("base64"), suppressionKey = randomBytes(32).toString("base64"), crypto = createMarketingEmailCrypto({ encryptionKey, suppressionKey }), confirmations: AuthEmail[] = [];
    const provider = fixtureMarketingEmailProvider({ now: base.now });
    const service = createMarketingEmailService({ database: base.database.prisma, crypto, baseURL: base.baseURL, sendConfirmationEmail: async (message) => { confirmations.push(structuredClone(message)); }, fromAddress: "newsletter@doodlefleet.example.com", providers: [provider.provider], now: base.now }); setFixtureMarketingEmailService(service);
    const http = marketingEmailHttp(base.baseURL, base.workspaceId, base.owner);
    const worker = createMarketingEmailWorker({ database: base.database.prisma, crypto, baseURL: base.baseURL, providers: [provider.provider], now: base.now, leaseMs: 10_000, retryDelayMs: 0 });
    const audience = options.migrateThrough ? null : await http.json<EmailAudienceDetail>(emailAudienceRoute, "POST", { name: "CosyHousePrints consenting readers", merchantName: "CosyHousePrints", senderName: "CosyHousePrints", requestKey: randomUUID() }, base.owner, {}, 201);
    async function subscribe(email: string, purposes: EmailPurpose[] = ["collection_news"], audienceId = audience!.audience.id) {
      const publicAudience = await http.json<PublicEmailAudience>(publicEmailAudienceRoute, "GET", undefined, null, { audienceId }); const before = confirmations.length;
      await http.json(publicEmailAudienceRoute + "/subscribe", "POST", { email, purposes, wordingVersion: publicAudience.wordingVersion, confirmed: true }, null, { audienceId });
      const message = confirmations.slice(before).findLast((item) => item.to === email); assert.ok(message, "The fixture confirmation is captured locally without sending real email.");
      return { publicAudience, message, ...marketingEmailLinks(message) };
    }
    async function confirm(token: string) { return http.json("email/confirm", "POST", { token, confirmed: true }, null); }
    async function withdraw(token: string) { return http.json("email/unsubscribe", "POST", { token, confirmed: true }, null); }
    async function createCampaign(changes: Record<string, unknown> = {}) { return http.json<EmailCampaignDetail>(emailCampaignRoute, "POST", { audienceId: audience!.audience.id, title: "Kingfisher collection announcement", purpose: "collection_news", subject: "Meet the Kingfisher print collection", body: "A new Kingfisher botanical print joins the CosyHousePrints collection. You requested collection news from this merchant.", requestKey: randomUUID(), ...changes }, base.operator, {}, 201); }
    async function approve(detail: EmailCampaignDetail) {
      let requested = await http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/request-approval", "POST", { revision: detail.revision.number, fingerprint: detail.revision.fingerprint, approverId: base.owner.id, dueDate: "2026-12-10", changeSummary: "Review the exact sender, subject, body and purpose-specific audience segment.", requestKey: randomUUID() }, base.operator, { campaignId: detail.campaign.id });
      const approval = requested.revision.approval; assert.ok(approval);
      await http.json("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: approval.titleVersion, decision: "approved", reason: "Merchant approves this exact collection announcement and consented audience purpose; transactional proof messages remain separate." }, base.owner, { id: approval.id });
      requested = await http.json<EmailCampaignDetail>(emailCampaignDetailRoute, "GET", undefined, base.owner, { campaignId: detail.campaign.id }); assert.equal(requested.revision.approval?.status, "approved"); return requested;
    }
    return { ...base, crypto, encryptionKey, suppressionKey, confirmations, provider, service, http, worker, audience, subscribe, confirm, withdraw, createCampaign, approve,
      async state(audienceId = audience!.audience.id) { return http.json<EmailAudienceDetail>(emailAudienceDetailRoute, "GET", undefined, base.owner, { audienceId }); },
      async campaign(campaignId: string) { return http.json<EmailCampaignDetail>(emailCampaignDetailRoute, "GET", undefined, base.owner, { campaignId }); },
      queueBody(detail: EmailCampaignDetail) { return { revision: detail.revision.number, fingerprint: detail.revision.fingerprint, providerKey: provider.provider.key, requestKey: randomUUID() }; },
    };
  } catch (error) { await base.close(); throw error; }
}
export type MarketingEmailFixture = Awaited<ReturnType<typeof createMarketingEmailFixture>>;
