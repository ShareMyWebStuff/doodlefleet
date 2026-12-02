export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/scenes/runtime" || specifier.endsWith("/lib/scenes/runtime.ts") || specifier === "@/lib/render-jobs/runtime" || specifier.endsWith("/lib/render-jobs/runtime.ts")) return nextResolve(new URL("./scene-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
