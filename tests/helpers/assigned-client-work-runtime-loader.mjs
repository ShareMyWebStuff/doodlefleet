export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/assigned-client-work/runtime" || specifier.endsWith("/lib/assigned-client-work/runtime.ts") || specifier === "@/lib/buyer-proofs/runtime" || specifier.endsWith("/lib/buyer-proofs/runtime.ts")) return nextResolve(new URL("./assigned-client-work-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
