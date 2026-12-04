export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/portfolio/runtime" || specifier.endsWith("/lib/portfolio/runtime.ts")) return nextResolve(new URL("./portfolio-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/portfolio/cache" || specifier.endsWith("/lib/portfolio/cache.ts")) return nextResolve(new URL("./portfolio-cache-runtime.ts", import.meta.url).href, context);
  if (specifier === "next/server") return nextResolve(new URL("./portfolio-server-runtime.mjs", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
