// Only tests register this dependency mapping. Production has no mock endpoint
// or authentication bypass; real sessions and the real queue service still run.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/render-jobs/runtime" || specifier.endsWith("/lib/render-jobs/runtime.ts")) return nextResolve(new URL("./render-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
