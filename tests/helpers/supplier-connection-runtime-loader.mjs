export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/supplier-connections/runtime" || specifier.endsWith("/lib/supplier-connections/runtime.ts")) return nextResolve(new URL("./supplier-connection-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
