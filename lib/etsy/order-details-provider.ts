import "server-only";

import type { EtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyReceiptRequest, isEtsyPersonalisationVariation, type EtsyReceiptContext } from "@/lib/etsy/receipt-provider";
import { EtsyProviderError } from "@/lib/etsy/provider";

export const ETSY_ORDER_DETAILS_SOURCES = [
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipt",
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceiptTransactionsByReceipt",
  "https://www.etsy.com/openapi/generated/oas/3.0.0.json",
  "https://developers.etsy.com/documentation/tutorials/personalization-migration/",
] as const;

/** Private, opt-in intake only. Never merge this into PP031 receipt snapshots,
 * general task evidence, provider errors or ordinary order-list responses. */
export type EtsyBuyerDetails = {
  receiptId: string; shopId: string; sellerUserId: string; sourceUpdatedTimestamp: number;
  addressAvailability: "available" | "unknown";
  address: { name: string | null; firstLine: string | null; secondLine: string | null; city: string | null; region: string | null; postalCode: string | null; countryIso: string | null };
  gift: { isGift: boolean | null; message: string | null; sender: string | null; instructions: string | null };
  transactions: { transactionId: string; listingId: string | null; productId: string | null; personalisation: { questionId: string | null; label: string; value: string }[] }[];
};
export type EtsyOrderDetailsSession = { context: EtsyReceiptContext; getBuyerDetails(receiptId: string): Promise<EtsyBuyerDetails | null> };
export type EtsyOrderDetailsProvider = { session(accessToken: string, context: EtsyReceiptContext, hooks?: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] }): EtsyOrderDetailsSession };

function invalid(): never { throw new EtsyProviderError("invalid_response"); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); return value as Record<string, unknown>; }
function id(value: unknown): string { const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value; if (typeof text !== "string" || !/^[1-9]\d{0,18}$/u.test(text) || BigInt(text) > 9_223_372_036_854_775_807n) invalid(); return text; }
function optionalId(value: unknown): string | null { return value === undefined || value === null || value === 0 || value === "0" ? null : id(value); }
function nullableText(value: unknown, maximum: number): string | null { if (value === null || value === undefined || value === "") return null; if (typeof value !== "string" || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) invalid(); return value; }
function timestamp(value: unknown): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 946_684_800 || value > 10_000_000_000) invalid(); return value; }
function list(value: unknown, maximum: number): unknown[] { if (!Array.isArray(value) || value.length > maximum) invalid(); return value; }

export function createEtsyOrderDetailsProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; maximumTransactions?: number; maximumResponseBytes?: number } = {}): EtsyOrderDetailsProvider {
  const maximum = options.maximumTransactions ?? 10_000;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100_000) throw new Error("Use a bounded Etsy order-details transaction limit.");
  return { session(accessToken, supplied, hooks = {}) {
    const context = { ...supplied, externalShopId: id(supplied.externalShopId), etsyUserId: id(supplied.etsyUserId) };
    if (typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken) || accessToken.split(".", 1)[0] !== context.etsyUserId) throw new EtsyProviderError("forbidden");
    const request = createEtsyReceiptRequest(configuration, accessToken, hooks, options);
    return { context, async getBuyerDetails(receiptId) {
      const selected = id(receiptId), path = `/v3/application/shops/${context.externalShopId}/receipts/${selected}`;
      const response = await request(path + "?legacy=false", true); if (response === null) return null;
      const raw = object(response);
      if (id(raw.receipt_id) !== selected || id(raw.seller_user_id) !== context.etsyUserId || raw.shop_id !== undefined && id(raw.shop_id) !== context.externalShopId) invalid();
      const sourceUpdatedTimestamp = timestamp(raw.updated_timestamp ?? raw.update_timestamp);
      const lineResponse = object(await request(path + "/transactions?legacy=false")), lines = list(lineResponse.results, maximum);
      if (typeof lineResponse.count !== "number" || !Number.isSafeInteger(lineResponse.count) || lineResponse.count !== lines.length) invalid();
      const transactions = lines.map((value) => {
        const line = object(value); if (id(line.receipt_id) !== selected || line.seller_user_id !== undefined && id(line.seller_user_id) !== context.etsyUserId) invalid();
        const personalisation = list(line.variations ?? [], 100).flatMap((value) => {
          const variation = object(value);
          // Only an explicit personalization question is buyer wording. Ordinary
          // Size/Frame choices and uploaded-file URLs are not text instructions.
          if (!isEtsyPersonalisationVariation(variation) || variation.mime_type !== undefined && variation.mime_type !== null && variation.mime_type !== "text/plain") return [];
          const question = variation.question_id === undefined || variation.question_id === null ? null : String(variation.question_id);
          if (question !== null && (!/^-?\d{1,19}$/u.test(question) || BigInt(question) < -9_223_372_036_854_775_808n || BigInt(question) > 9_223_372_036_854_775_807n)) invalid();
          return [{ questionId: question, label: nullableText(variation.formatted_name, 1000) ?? "", value: nullableText(variation.formatted_value, 4000) ?? "" }];
        });
        const questionIds = personalisation.flatMap((field) => field.questionId === null ? [] : [field.questionId]);
        if (new Set(questionIds).size !== questionIds.length) invalid();
        return { transactionId: id(line.transaction_id), listingId: optionalId(line.listing_id), productId: optionalId(line.product_id), personalisation };
      });
      if (new Set(transactions.map((line) => line.transactionId)).size !== transactions.length) invalid();
      const address = { name: nullableText(raw.name, 300), firstLine: nullableText(raw.first_line, 500), secondLine: nullableText(raw.second_line, 500), city: nullableText(raw.city, 200), region: nullableText(raw.state, 200), postalCode: nullableText(raw.zip, 100), countryIso: nullableText(raw.country_iso, 2) };
      if (address.countryIso !== null && !/^[A-Z]{2}$/u.test(address.countryIso)) invalid();
      if (raw.is_gift !== null && raw.is_gift !== undefined && typeof raw.is_gift !== "boolean") invalid();
      // Postal fields may be withheld by Etsy. A country/name alone does not
      // establish that an address was available, complete or carrier-verified.
      const addressAvailability = [address.firstLine, address.secondLine, address.city, address.region, address.postalCode].some((value) => Boolean(value?.trim())) ? "available" as const : "unknown" as const;
      return { receiptId: selected, shopId: context.externalShopId, sellerUserId: context.etsyUserId, sourceUpdatedTimestamp, addressAvailability, address, gift: { isGift: raw.is_gift === undefined ? null : raw.is_gift as boolean | null, message: nullableText(raw.gift_message, 4000), sender: nullableText(raw.gift_sender, 300), instructions: null }, transactions };
    } };
  } };
}
