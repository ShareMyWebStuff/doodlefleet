// Only the test runner registers this loader. API authentication and the real
// artwork service still run; only the private object-store dependency changes.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/artwork/runtime" || specifier.endsWith("/lib/artwork/runtime.ts")) {
    return nextResolve(new URL("./artwork-runtime.ts", import.meta.url).href, context);
  }
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
