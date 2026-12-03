export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/handover/runtime" || specifier.endsWith("/lib/handover/runtime.ts")) return nextResolve(new URL("./handover-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
