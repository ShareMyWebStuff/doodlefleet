import { safeWorkReturnTo } from "@/lib/workspaces/work-links";

export type ListingView = "details" | "variants" | "media";
export function listingEditorTab(value: unknown): ListingView { return value === "variants" || value === "media" ? value : "details"; }
export function listingLibraryHref(workspaceId: string, filters: { q?: string | null; shopId?: string | null; channel?: string | null; completeness?: string; page?: number | string }) {
  const search = new URLSearchParams();
  for (const key of ["q", "shopId", "channel", "completeness", "page"] as const) {
    const value = filters[key]; if (value && !(key === "completeness" && value === "all") && !(key === "page" && String(value) === "1")) search.set(key, String(value));
  }
  return `/workspaces/${workspaceId}/listings${search.size ? `?${search}` : ""}`;
}
export function safeListingReturnTo(value: unknown, workspaceId: string) {
  const base = `/workspaces/${workspaceId}/listings`;
  if (typeof value !== "string" || value.length > 4096 || /[\\\u0000-\u001f\u007f#]/u.test(value)) return base;
  if (value.startsWith(`/workspaces/${workspaceId}/work`)) return safeWorkReturnTo(value, workspaceId);
  const split = value.indexOf("?"); const path = split === -1 ? value : value.slice(0, split); if (path !== base) return base;
  const search = new URLSearchParams(split === -1 ? "" : value.slice(split + 1)); const result: Record<string, string> = {};
  for (const [key, item] of search) { if (!["q", "shopId", "channel", "completeness", "page"].includes(key) || Object.hasOwn(result, key) || item.length > 200 || /[\u0000-\u001f\u007f]/u.test(item)) return base; result[key] = item; }
  if (result.channel && !["etsy", "shopify", "woocommerce", "unassigned"].includes(result.channel)) return base;
  if (result.completeness && !["all", "complete", "incomplete"].includes(result.completeness)) return base;
  if (result.page && (!/^[1-9]\d{0,5}$/u.test(result.page))) return base;
  return listingLibraryHref(workspaceId, result);
}
