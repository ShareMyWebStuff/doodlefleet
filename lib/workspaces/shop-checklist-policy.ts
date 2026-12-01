export const SHOP_CHECKLIST_ITEMS = [
  { id: "04.01", title: "Account ownership and delegated access", description: "Record who owns the shop, domain and relevant provider accounts, and who has delegated access.", externalHint: "The merchant checks the relevant marketplace, domain registrar and provider account settings." },
  { id: "04.02", title: "Identity and payment verification", description: "Record the merchant's completion of external identity or payment verification.", externalHint: "The merchant completes verification on the relevant provider's own website." },
  { id: "04.04", title: "Payout and supplier responsibilities", description: "Record who receives marketplace payouts and who pays supplier charges.", externalHint: "The merchant checks marketplace payout and supplier billing settings on each provider's website." },
  { id: "04.05", title: "Delivery, returns and cancellation policies", description: "Record the applicable policy versions and exact wording for this shop and market.", externalHint: "The merchant checks the policies displayed by the marketplace or shop for this market." },
  { id: "04.07", title: "Recovery contact and access revocation", description: "Record the recovery contact and who can revoke access if needed.", externalHint: "The merchant checks recovery contacts and access controls on the relevant provider's website." },
  { id: "04.09", title: "Trader and product information by market", description: "Record trader and product information for the named reviewer to assess in this sales market.", externalHint: "The merchant records the relevant provider or official information source for the intended market." },
] as const;
export type ShopChecklistSourceId = typeof SHOP_CHECKLIST_ITEMS[number]["id"];
export type ShopChecklistDetails = Record<string, string | null>;
export type ShopChecklistDetailField = { name: string; label: string; maxLength?: number; options?: { value: string; label: string }[] };
export const SHOP_CHECKLIST_POLICY_KINDS = ["delivery", "returns", "cancellation"] as const;
const policyFields = SHOP_CHECKLIST_POLICY_KINDS.flatMap((kind) => {
  const label = kind[0].toUpperCase() + kind.slice(1);
  return [
    { name: kind + "PolicyApplicability", label: label + " policy applicability", options: [{ value: "", label: "Not recorded yet" }, { value: "applicable", label: "Applicable" }, { value: "not_applicable", label: "Not applicable" }] },
    { name: kind + "PolicyVersion", label: label + " policy version", maxLength: 200 },
    { name: kind + "PolicyTerms", label: label + " policy wording" },
    { name: kind + "PolicyReference", label: label + " policy non-sensitive reference", maxLength: 500 },
    { name: kind + "PolicyNotApplicableReason", label: label + " policy not-applicable reason", maxLength: 1000 },
  ];
});
export const SHOP_CHECKLIST_DETAIL_FIELDS: Record<ShopChecklistSourceId, readonly ShopChecklistDetailField[]> = {
  "04.01": [{ name: "shopAccountOwner", label: "Shop account owner" }, { name: "domainOwner", label: "Domain owner (or why no domain applies)" }, { name: "providerAccountOwners", label: "Relevant provider account owners" }, { name: "delegatedAccess", label: "Who has delegated access and what they can do" }],
  "04.02": [{ name: "providerName", label: "Verification provider" }, { name: "verificationType", label: "Identity or payment verification completed" }, { name: "verificationResponsiblePerson", label: "Merchant responsible for external verification" }],
  "04.04": [{ name: "payoutRecipient", label: "Marketplace payout recipient" }, { name: "supplierBillingContact", label: "Person responsible for supplier charges" }],
  "04.05": policyFields,
  "04.07": [{ name: "recoveryContact", label: "Recovery contact (name or business contact reference)" }, { name: "accessRevoker", label: "Who can revoke provider access" }],
  "04.09": [{ name: "traderInformation", label: "Trader information to review" }, { name: "productInformation", label: "Product information to review" }, { name: "marketReviewScope", label: "What the named reviewer must assess for this market" }],
};
export class ShopChecklistPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "ShopChecklistPolicyError"; }
}
export function shopChecklistDefinition(sourceId: unknown) {
  const definition = SHOP_CHECKLIST_ITEMS.find((item) => item.id === sourceId);
  if (!definition) throw new ShopChecklistPolicyError("Choose a supported shop checklist item.");
  return definition;
}
export function shopChecklistText(value: unknown, label: string, max = 4000): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /\u0000/u.test(value)) throw new ShopChecklistPolicyError(`${label} must contain between 1 and ${max} characters.`);
  // These fields are responsibility/terms records, not a credential store.
  if (/\b(?:password|passcode|recovery\s+codes?|bank\s+account\s+number|routing\s+number)\s*[:=]/iu.test(value)) throw new ShopChecklistPolicyError("Use names and non-sensitive references only. Keep passwords, recovery codes and full banking details on the provider's website.");
  return value.trim();
}
export function optionalShopChecklistText(value: unknown, label: string, max = 4000): string | null {
  return value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim()) ? null : shopChecklistText(value, label, max);
}
export function normalizeShopChecklistDetails(sourceId: unknown, input: unknown): ShopChecklistDetails {
  const source = shopChecklistDefinition(sourceId).id;
  const fields = SHOP_CHECKLIST_DETAIL_FIELDS[source];
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !fields.some((field) => field.name === key))) throw new ShopChecklistPolicyError("Provide only the supported responsibility and evidence fields for this checklist item.");
  const values = input as Record<string, unknown>;
  return Object.fromEntries(fields.map((field) => {
    const value = optionalShopChecklistText(values[field.name], field.label, field.maxLength);
    if (field.options && value !== null && !field.options.some((option) => option.value === value)) throw new ShopChecklistPolicyError("Choose applicable or not applicable for each policy.");
    return [field.name, value];
  }));
}
export function validateCompletedShopChecklistDetails(sourceId: unknown, details: ShopChecklistDetails): void {
  const source = shopChecklistDefinition(sourceId).id;
  if (source === "04.05") {
    for (const kind of SHOP_CHECKLIST_POLICY_KINDS) {
      const applicability = details[kind + "PolicyApplicability"];
      if (applicability === "not_applicable") {
        if (!details[kind + "PolicyNotApplicableReason"]) throw new ShopChecklistPolicyError(`Explain why the ${kind} policy does not apply in this market.`);
      } else if (applicability !== "applicable" || !details[kind + "PolicyVersion"] || !details[kind + "PolicyTerms"]) throw new ShopChecklistPolicyError(`Record the ${kind} policy applicability, version and exact wording before reporting completion.`);
    }
    return;
  }
  for (const field of SHOP_CHECKLIST_DETAIL_FIELDS[source]) if (!details[field.name]) throw new ShopChecklistPolicyError(`Record ${field.label.toLowerCase()} before reporting completion.`);
}
export function normalizeShopChecklistMarket(value: unknown): string {
  if (typeof value !== "string") throw new ShopChecklistPolicyError("Choose a two-letter sales market country code.");
  const code = value.trim().toUpperCase() === "UK" ? "GB" : value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/u.test(code)) throw new ShopChecklistPolicyError("Choose a two-letter sales market country code.");
  const label = new Intl.DisplayNames(["en-GB"], { type: "region", fallback: "code" }).of(code);
  if (!label || label === code || label === "Unknown Region") throw new ShopChecklistPolicyError("Choose a recognised sales market country code.");
  return code;
}
export function shopChecklistMarketLabel(value: unknown): string {
  return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(normalizeShopChecklistMarket(value))!;
}
export const SHOP_CHECKLIST_COMMON_MARKETS = ["GB", "IE", "US", "CA", "AU", "NZ", "FR", "DE", "ES", "IT", "NL"].map((code) => ({ code, label: shopChecklistMarketLabel(code) }));
export function safeShopChecklistUrl(value: unknown): string | null {
  const clean = optionalShopChecklistText(value, "External provider URL", 2048);
  if (clean === null) return null;
  try {
    const url = new URL(clean);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || /[\u0000-\u0020\u007f]/u.test(clean) || url.href.length > 2048) throw new Error("Invalid URL");
    return url.href;
  } catch { throw new ShopChecklistPolicyError("Use the provider's HTTP or HTTPS website address without credentials, query parameters or recovery tokens."); }
}
