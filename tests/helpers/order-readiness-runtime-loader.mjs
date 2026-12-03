export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/order-readiness/runtime" || specifier.endsWith("/lib/order-readiness/runtime.ts")) return nextResolve(new URL("./order-readiness-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
