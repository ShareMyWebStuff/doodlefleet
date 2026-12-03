export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/transactions/runtime" || specifier.endsWith("/lib/transactions/runtime.ts")) return nextResolve(new URL("./transactions-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
