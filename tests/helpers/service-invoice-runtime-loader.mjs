export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/service-invoices/runtime" || specifier.endsWith("/lib/service-invoices/runtime.ts")) return nextResolve(new URL("./service-invoice-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
