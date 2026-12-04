export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/product-feeds/runtime" || specifier.endsWith("/lib/product-feeds/runtime.ts")) return nextResolve(new URL("./product-feed-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/content-calendar/runtime" || specifier.endsWith("/lib/content-calendar/runtime.ts")) return nextResolve(new URL("./content-calendar-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
