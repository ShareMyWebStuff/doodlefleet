export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/suppliers/runtime" || specifier.endsWith("/lib/suppliers/runtime.ts")) return nextResolve(new URL("./supplier-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
