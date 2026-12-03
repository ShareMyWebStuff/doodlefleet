export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/supplier-orders/runtime" || specifier.endsWith("/lib/supplier-orders/runtime.ts")) return nextResolve(new URL("./supplier-orders-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
