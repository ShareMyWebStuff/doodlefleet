export async function resolve(specifier, context, nextResolve) {
  if (["@/lib/order-cancellations/runtime", "@/lib/order-refunds/runtime"].includes(specifier) || specifier.endsWith("/lib/order-cancellations/runtime.ts") || specifier.endsWith("/lib/order-refunds/runtime.ts")) return nextResolve(new URL("./cancellations-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
