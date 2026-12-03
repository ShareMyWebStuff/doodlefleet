export async function resolve(specifier, context, nextResolve) {
  if (["@/lib/customer-cases/runtime", "@/lib/customer-cases/evidence-runtime"].includes(specifier) || specifier.endsWith("/lib/customer-cases/runtime.ts") || specifier.endsWith("/lib/customer-cases/evidence-runtime.ts")) return nextResolve(new URL("./customer-cases-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
