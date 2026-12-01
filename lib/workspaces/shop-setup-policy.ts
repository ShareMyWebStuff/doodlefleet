export const SHOP_SETUP_GROUPS = [
  { key: "sections", title: "Shop sections" },
  { key: "branding", title: "Branding" },
  { key: "about", title: "About and FAQs" },
  { key: "policies", title: "Policies" },
  { key: "delivery", title: "Delivery and processing" },
  { key: "product_options", title: "Product options" },
] as const;
export type ShopSetupGroup = typeof SHOP_SETUP_GROUPS[number]["key"];
export type ShopSetupContent = {
  sections: { id: string; title: string }[];
  branding: { logoReference: string | null; bannerReference: string | null };
  about: { text: string | null; faqs: { id: string; question: string; answer: string }[] };
  delivery: { destinations: string | null; processingEstimate: string | null };
  productOptions: { id: string; name: string; values: string[] }[];
};
export class ShopSetupPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "ShopSetupPolicyError"; }
}
export function emptyShopSetupContent(): ShopSetupContent {
  return { sections: [], branding: { logoReference: null, bannerReference: null }, about: { text: null, faqs: [] }, delivery: { destinations: null, processingEstimate: null }, productOptions: [] };
}
export function shopSetupFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new ShopSetupPolicyError("Provide only the supported shop setup fields.");
  return value as Record<string, unknown>;
}
export function shopSetupText(value: unknown, label: string, max = 4000): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /\u0000/u.test(value)) throw new ShopSetupPolicyError(`${label} must contain between 1 and ${max} characters.`);
  if (/\b(?:password|passcode|recovery\s+codes?|bank\s+account\s+number|routing\s+number)\s*[:=]/iu.test(value)) throw new ShopSetupPolicyError("Use buyer-facing settings and non-sensitive references, not account credentials or banking details.");
  return value.trim();
}
export function optionalShopSetupText(value: unknown, label: string, max = 4000): string | null {
  return value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim()) ? null : shopSetupText(value, label, max);
}
export function shopSetupRequestKey(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value)) throw new ShopSetupPolicyError("Provide a valid request key.");
  return value.toLowerCase();
}
export function normalizeShopSetupChannel(value: unknown): string {
  const channel = shopSetupText(value, "Intended sales channel", 40).toLowerCase().replace(/\s+/gu, "-");
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/u.test(channel)) throw new ShopSetupPolicyError("Use a sales channel name containing letters, numbers, spaces, underscores or hyphens.");
  return channel;
}
export function safeShopSetupUrl(value: unknown): string {
  const clean = shopSetupText(value, "Public shop URL", 2048);
  try {
    const url = new URL(clean);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || /[\u0000-\u0020\u007f]/u.test(clean) || url.href.length > 2048 || [...url.searchParams.keys()].some((key) => /(?:token|password|passcode|recovery|secret|credential|api[_-]?key)/iu.test(key))) throw new Error("Invalid URL");
    return url.href;
  } catch { throw new ShopSetupPolicyError("Use a complete public HTTP or HTTPS shop URL without credentials or sign-in tokens."); }
}
function rows(value: unknown, label: string, max: number): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new ShopSetupPolicyError(`${label} must contain up to ${max} entries.`);
  return value;
}
function rowId(value: unknown, seen: Set<string>): string {
  const id = shopSetupRequestKey(value);
  if (seen.has(id)) throw new ShopSetupPolicyError("Each ordered entry needs a unique ID.");
  seen.add(id); return id;
}
export function normalizeShopSetupContent(input: unknown): ShopSetupContent {
  const value = shopSetupFields(input, ["sections", "branding", "about", "delivery", "productOptions"]);
  const branding = shopSetupFields(value.branding ?? {}, ["logoReference", "bannerReference"]);
  const about = shopSetupFields(value.about ?? {}, ["text", "faqs"]);
  const delivery = shopSetupFields(value.delivery ?? {}, ["destinations", "processingEstimate"]);
  const sectionIds = new Set<string>(); const faqIds = new Set<string>(); const optionIds = new Set<string>();
  return {
    sections: rows(value.sections, "Shop sections", 50).map((entry) => { const item = shopSetupFields(entry, ["id", "title"]); return { id: rowId(item.id, sectionIds), title: shopSetupText(item.title, "Section title", 120) }; }),
    branding: { logoReference: optionalShopSetupText(branding.logoReference, "Logo reference", 1000), bannerReference: optionalShopSetupText(branding.bannerReference, "Banner reference", 1000) },
    about: { text: optionalShopSetupText(about.text, "About text", 8000), faqs: rows(about.faqs, "FAQs", 25).map((entry) => { const item = shopSetupFields(entry, ["id", "question", "answer"]); return { id: rowId(item.id, faqIds), question: shopSetupText(item.question, "FAQ question", 300), answer: shopSetupText(item.answer, "FAQ answer", 4000) }; }) },
    delivery: { destinations: optionalShopSetupText(delivery.destinations, "Delivery destinations"), processingEstimate: optionalShopSetupText(delivery.processingEstimate, "Processing estimate", 2000) },
    productOptions: rows(value.productOptions, "Product options", 20).map((entry) => {
      const item = shopSetupFields(entry, ["id", "name", "values"]); const offered = rows(item.values, "Offered option values", 40).map((offered) => shopSetupText(offered, "Option value", 120));
      if (!offered.length || new Set(offered).size !== offered.length) throw new ShopSetupPolicyError("Each product option needs at least one distinct offered value.");
      return { id: rowId(item.id, optionIds), name: shopSetupText(item.name, "Product option name", 120), values: offered };
    }),
  };
}
