export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/ebay-pilot/runtime" || specifier.endsWith("/lib/ebay-pilot/runtime.ts")) return nextResolve(new URL("./ebay-pilot-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
