// Tests keep the real sessions, service and workspace checks, while substituting
// private storage only through this test-owned module. Production has no switch.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/mockups/runtime" || specifier.endsWith("/lib/mockups/runtime.ts")) return nextResolve(new URL("./mockup-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
