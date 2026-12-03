export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/supplier-tracking/runtime" || specifier.endsWith("/lib/supplier-tracking/runtime.ts")) return nextResolve(new URL("./supplier-tracking-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
