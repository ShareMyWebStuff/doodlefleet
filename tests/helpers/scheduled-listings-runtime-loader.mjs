export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/scheduled-listings/runtime" || specifier.endsWith("/lib/scheduled-listings/runtime.ts")) return nextResolve(new URL("./scheduled-listings-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
