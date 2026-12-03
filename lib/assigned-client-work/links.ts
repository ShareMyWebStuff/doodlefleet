import { ASSIGNED_WORK_PATH, assignedWorkQuery, parseAssignedWorkFilters } from "@/lib/assigned-client-work/policy";

/** Navigation state is never workspace authority. Accept only the local desk
 * and its supported filters; never an arbitrary return URL or form target. */
export function safeDeskReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096 || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const url = new URL(value, "https://desk.invalid");
    if (url.origin !== "https://desk.invalid" || url.pathname !== ASSIGNED_WORK_PATH || url.hash || [...url.searchParams.keys()].some((key) => url.searchParams.getAll(key).length !== 1)) return null;
    const filters = parseAssignedWorkFilters(Object.fromEntries(url.searchParams));
    return ASSIGNED_WORK_PATH + assignedWorkQuery(filters);
  } catch { return null; }
}

export function withDeskReturnTo(href: string, returnTo: unknown) {
  const desk = safeDeskReturnTo(returnTo);
  if (!desk || !href.startsWith("/") || href.startsWith("//")) return href;
  const url = new URL(href, "https://desk.invalid");
  if (url.origin !== "https://desk.invalid") return href;
  url.searchParams.set("deskReturnTo", desk);
  return url.pathname + url.search + url.hash;
}
