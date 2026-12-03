export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/governance/runtime" || specifier.endsWith("/lib/governance/runtime.ts")) return nextResolve(new URL("./governance-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/artwork/runtime" || specifier.endsWith("/lib/artwork/runtime.ts")) return nextResolve(new URL("./artwork-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
