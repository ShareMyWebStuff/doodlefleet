export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/collections/runtime" || specifier.endsWith("/lib/collections/runtime.ts")) return nextResolve(new URL("./collection-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/artwork/runtime" || specifier.endsWith("/lib/artwork/runtime.ts")) return nextResolve(new URL("./artwork-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
