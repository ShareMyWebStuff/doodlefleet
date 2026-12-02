export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/personalisation/runtime" || specifier.endsWith("/lib/personalisation/runtime.ts")) return nextResolve(new URL("./personalisation-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
