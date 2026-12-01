export const BRIEF_CONTENT_FIELDS = ["intendedBuyers", "purchaseOccasions", "positioningReason", "initialChannels", "deliveryCountries", "marketReasons", "proposedName", "voice", "palette", "visualReferences"] as const;
export type BriefContent = Record<typeof BRIEF_CONTENT_FIELDS[number], string | null>;
export const BRIEF_FINDING_TYPES = ["buyer_observation", "comparable_product", "competitor_observation"] as const;
export const BRIEF_ISSUE_KINDS = ["missing_asset", "unresolved_right", "open_decision"] as const;
export const BRIEF_CHECK_KINDS = ["name", "domain", "social_handle"] as const;
export class BriefPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "BriefPolicyError"; }
}
export function normalizeBriefContent(input: unknown): BriefContent {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !(BRIEF_CONTENT_FIELDS as readonly string[]).includes(key))) throw new BriefPolicyError("Provide only the supported brief fields.");
  const source = input as Record<string, unknown>;
  return Object.fromEntries(BRIEF_CONTENT_FIELDS.map((key) => {
    const value = Object.hasOwn(source, key) ? source[key] : null;
    if (value === undefined || value === null || value === "") return [key, null];
    if (typeof value !== "string" || value.trim().length > 4000 || /\u0000/u.test(value)) throw new BriefPolicyError("Brief text must contain up to 4000 characters.");
    return [key, value.trim() || null];
  })) as BriefContent;
}
export function safeBriefUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 2048 || /[\u0000-\u0020\u007f]/u.test(value.trim())) throw new BriefPolicyError("Use a complete HTTP or HTTPS source URL of up to 2048 characters.");
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048) throw new Error("Invalid URL");
    return url.href;
  } catch { throw new BriefPolicyError("Use a complete HTTP or HTTPS source URL of up to 2048 characters."); }
}
