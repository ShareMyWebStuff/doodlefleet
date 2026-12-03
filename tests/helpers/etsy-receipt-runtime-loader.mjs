export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/etsy-receipts/runtime" || specifier.endsWith("/lib/etsy-receipts/runtime.ts")) return nextResolve(new URL("./etsy-receipt-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
