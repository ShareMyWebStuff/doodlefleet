// This module is registered only by tests. Production keeps its actual private
// storage adapter, verified sessions and workspace access checks.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/prints/runtime" || specifier.endsWith("/lib/prints/runtime.ts")) return nextResolve(new URL("./print-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/render-jobs/runtime" || specifier.endsWith("/lib/render-jobs/runtime.ts")) return nextResolve(new URL("./render-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
