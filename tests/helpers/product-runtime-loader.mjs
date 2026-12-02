export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/products/runtime" || specifier.endsWith("/lib/products/runtime.ts")) return nextResolve(new URL("./product-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
