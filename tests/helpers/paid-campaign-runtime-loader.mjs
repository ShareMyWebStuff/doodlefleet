export async function resolve(specifier, context, nextResolve) {
  if (!context.parentURL?.endsWith("/paid-campaign-approval-runtime.ts") && (specifier === "@/lib/workspaces/approvals" || specifier.endsWith("/lib/workspaces/approvals.ts"))) return nextResolve(new URL("./paid-campaign-approval-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/paid-campaigns/runtime" || specifier.endsWith("/lib/paid-campaigns/runtime.ts")) return nextResolve(new URL("./paid-campaign-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/content-calendar/runtime" || specifier.endsWith("/lib/content-calendar/runtime.ts")) return nextResolve(new URL("./content-calendar-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
