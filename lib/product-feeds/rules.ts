/** Primary documentation checked on 4 December 2026. The rules are a local
 * preparation gate; only Merchant Center can determine product approval. */
export const GOOGLE_FEED_RULESET_VERSION = "google-merchant-2026-12-04";
export const GOOGLE_FEED_RULE_SOURCES = [
  { title: "Google product data specification", url: "https://support.google.com/merchants/answer/7052112", checkedAt: "2026-12-04" },
  { title: "Google online store domain and checkout requirements", url: "https://support.google.com/merchants/answer/12160471", checkedAt: "2026-12-04" },
  { title: "Google verified-domain requirements", url: "https://support.google.com/merchants/answer/12158934", checkedAt: "2026-12-04" },
  { title: "Google image requirements", url: "https://support.google.com/merchants/answer/6324350", checkedAt: "2026-12-04", effectiveFrom: "2027-01-31T00:00:00Z" },
  { title: "Google TSV product file format", url: "https://support.google.com/merchants/answer/12631822", checkedAt: "2026-12-04" },
  { title: "Google source updates and removal", url: "https://support.google.com/merchants/answer/16488800", checkedAt: "2026-12-04" },
  { title: "Merchant API product inputs and processed status", url: "https://developers.google.com/merchant/api/guides/products/add-manage", checkedAt: "2026-12-04" },
] as const;
const specification = GOOGLE_FEED_RULE_SOURCES[0].url;
const domainSource = GOOGLE_FEED_RULE_SOURCES[1].url;
const imageSource = GOOGLE_FEED_RULE_SOURCES[3].url;
export type ProductFeedRuleIssue = { field: string; code: string; message: string; severity: "blocking" | "advisory"; source: string; effectiveFrom?: string };
export type GoogleFeedRuleItem = {
  id: string; title: string; description: string; link: string; imageLink: string;
  priceMinor: number; currency: string; availability: string;
  availabilityDate?: string | null; brand?: string | null; gtin?: string | null;
  mpn?: string | null; identifierExists?: boolean | null;
  imageWidth?: number; imageHeight?: number; imageBytes?: number;
};

/** This parses only. No merchant-controlled URL is fetched by this module,
 * the feed worker or its default provider registry. HTTPS, public hostnames
 * and absence of signed credentials are DoodleFleet security conventions. */
export function publicFeedUrl(value: unknown): URL | null {
  if (typeof value !== "string" || !value || value.length > 2000 || /[\u0000-\u0020\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value), host = url.hostname.toLowerCase().replace(/\.$/u, "");
    if (url.protocol !== "https:" || url.username || url.password || url.hash || url.port && url.port !== "443" || !host.includes(".") || host.includes(":") || /^\d+(?:\.\d+){3}$/u.test(host) || host === "localhost" || /(?:^|\.)(?:localhost|local|internal|invalid|test)$/u.test(host)) return null;
    for (const key of url.searchParams.keys()) if (/(?:^|[-_])(?:token|signature|sig|credential|authorization|password|secret|expires|x-amz|x-goog)(?:$|[-_])/iu.test(key)) return null;
    if (/^\/(?:api\/)?(?:workspaces|private|buyer-proofs)(?:\/|$)/iu.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}
function sameDomain(url: URL, domain: URL) {
  const expected = domain.hostname.toLowerCase().replace(/^www\./u, ""), actual = url.hostname.toLowerCase().replace(/^www\./u, "");
  return actual === expected || actual.endsWith("." + expected);
}
function marketplace(url: URL) { return url.hostname === "etsy.com" || url.hostname.endsWith(".etsy.com"); }
function issue(field: string, code: string, message: string, source: string = specification): ProductFeedRuleIssue { return { field, code, message, severity: "blocking", source }; }

export function googleFeedAccountIssues(input: {
  accountId: string; dataSourceId: string; domain: string;
  accountVerified: boolean; domainVerified: boolean; checkoutVerified: boolean;
  checkoutUrl?: string | null; checkoutFinalUrl?: string | null;
}): ProductFeedRuleIssue[] {
  const issues: ProductFeedRuleIssue[] = [], domain = publicFeedUrl(input.domain);
  if (!input.accountId?.trim() || !input.dataSourceId?.trim() || !input.accountVerified) issues.push(issue("account", "account_unverified", "Record current evidence for the intended Merchant Center account and owning data source.", domainSource));
  if (!domain || domain.pathname !== "/" || domain.search || marketplace(domain) || !input.domainVerified) issues.push(issue("domain", "domain_unverified", "Verify and claim the merchant's own website domain for this Merchant Center account.", GOOGLE_FEED_RULE_SOURCES[2].url));
  const checkout = publicFeedUrl(input.checkoutFinalUrl || input.checkoutUrl);
  if (!input.checkoutVerified || !domain || !checkout || !sameDomain(checkout, domain) || marketplace(checkout)) issues.push(issue("checkout", "checkout_unverified", "Confirm that a buyer can purchase on the verified merchant website. A branded page that redirects to Etsy does not meet this requirement.", domainSource));
  return issues;
}

export function googleFeedItemIssues(item: GoogleFeedRuleItem, context: { domain: string; at?: Date }): ProductFeedRuleIssue[] {
  const issues: ProductFeedRuleIssue[] = [];
  for (const [field, value, limit] of [["id", item.id, 50], ["title", item.title, 150], ["description", item.description, 5000]] as const) {
    if (typeof value !== "string" || !value.trim() || [...value].length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) issues.push(issue(field, `${field}_invalid`, `Provide ${field} using 1 to ${limit} characters.`));
  }
  const domain = publicFeedUrl(context.domain), link = publicFeedUrl(item.link), image = publicFeedUrl(item.imageLink);
  if (!domain || !link || !sameDomain(link, domain) || marketplace(link)) issues.push(issue("link", "landing_domain_mismatch", "Use the exact product page on the verified merchant domain, without redirecting the buyer to Etsy.", GOOGLE_FEED_RULE_SOURCES[2].url));
  if (!image) issues.push(issue("imageLink", "image_url_private_or_invalid", "Use a stable public HTTPS display-image URL. Private workspace downloads and expiring signed URLs cannot be exported.", "peppypress:public-feed-security"));
  if (!Number.isSafeInteger(item.priceMinor) || item.priceMinor <= 0 || !/^[A-Z]{3}$/u.test(item.currency)) issues.push(issue("price", "price_invalid", "Provide a positive price in integer minor units and its ISO currency; it must match the product page and checkout."));
  if (!["in_stock", "out_of_stock", "preorder", "backorder"].includes(item.availability)) issues.push(issue("availability", "availability_invalid", "Use in_stock, out_of_stock, preorder or backorder and match the landing page."));
  if (["preorder", "backorder"].includes(item.availability) && (!item.availabilityDate || !Number.isFinite(new Date(item.availabilityDate).getTime()))) issues.push(issue("availabilityDate", "availability_date_missing", "Provide the availability date for a preorder or backorder."));
  if (item.brand && [...item.brand].length > 70) issues.push(issue("brand", "brand_invalid", "Keep the recorded manufacturer or recognised brand within 70 characters."));
  if (item.mpn && [...item.mpn].length > 70) issues.push(issue("mpn", "mpn_invalid", "Keep the manufacturer's part number within 70 characters."));
  if (item.gtin) {
    const digits = item.gtin, body = digits.slice(0, -1), sum = [...body].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
    if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/u.test(digits) || (10 - sum % 10) % 10 !== Number(digits.at(-1))) issues.push(issue("gtin", "gtin_invalid", "Use the actual assigned GTIN with a valid length and check digit. Do not invent an identifier."));
  }
  if (!item.gtin && !(item.brand && item.mpn) && item.identifierExists !== false) issues.push(issue("identifierExists", "identifiers_unconfirmed", "Record the assigned identifiers, or explicitly confirm that no GTIN or brand-and-MPN combination exists for this print."));
  if (item.identifierExists === false && (item.gtin || item.brand && item.mpn)) issues.push(issue("identifierExists", "identifiers_conflicting", "This print has recorded product identifiers. Remove the no-identifiers claim."));
  if (item.imageWidth !== undefined || item.imageHeight !== undefined) {
    const width = item.imageWidth ?? 0, height = item.imageHeight ?? 0;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height > 64_000_000) issues.push(issue("imageLink", "image_dimensions_invalid", "Use a verified display image with readable dimensions no larger than 64 megapixels.", imageSource));
    else if (width < 500 || height < 500) {
      const effectiveFrom = "2027-01-31T00:00:00Z", required = (context.at ?? new Date()).getTime() >= new Date(effectiveFrom).getTime();
      issues.push({ field: "imageLink", code: "image_500_requirement", message: required ? "Google requires a display image at least 500 by 500 pixels." : "Prepare an image at least 500 by 500 pixels for Google's requirement effective 31 January 2027.", severity: required ? "blocking" : "advisory", source: imageSource, effectiveFrom });
    }
  }
  if (item.imageBytes !== undefined && (!Number.isSafeInteger(item.imageBytes) || item.imageBytes <= 0 || item.imageBytes > 16 * 1024 * 1024)) issues.push(issue("imageLink", "image_size_invalid", "Use a non-empty display image no larger than Google's 16 MB limit.", imageSource));
  return issues;
}
