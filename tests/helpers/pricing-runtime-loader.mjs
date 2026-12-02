export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/pricing/runtime" || specifier.endsWith("/lib/pricing/runtime.ts")) return nextResolve(new URL("./pricing-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
