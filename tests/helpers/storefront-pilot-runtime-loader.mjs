export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/storefront-pilot/runtime" || specifier.endsWith("/lib/storefront-pilot/runtime.ts")) return nextResolve(new URL("./storefront-pilot-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
