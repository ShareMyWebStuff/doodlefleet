export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/catalogue-impact/runtime" || specifier.endsWith("/lib/catalogue-impact/runtime.ts")) return nextResolve(new URL("./catalogue-impact-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
