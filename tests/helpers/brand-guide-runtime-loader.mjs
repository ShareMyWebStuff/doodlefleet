export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/brand-guides/runtime" || specifier.endsWith("/lib/brand-guides/runtime.ts")) return nextResolve(new URL("./brand-guide-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
