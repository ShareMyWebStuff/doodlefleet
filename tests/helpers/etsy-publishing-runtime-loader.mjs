export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/etsy-publishing/runtime" || specifier.endsWith("/lib/etsy-publishing/runtime.ts")) return nextResolve(new URL("./etsy-publishing-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/listings/runtime" || specifier.endsWith("/lib/listings/runtime.ts")) return nextResolve(new URL("./listing-editor-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
