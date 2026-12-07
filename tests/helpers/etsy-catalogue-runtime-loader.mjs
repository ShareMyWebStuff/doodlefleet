export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/etsy-imports/catalogue-runtime" || specifier.endsWith("/lib/etsy-imports/catalogue-runtime.ts")) return nextResolve(new URL("./etsy-catalogue-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
