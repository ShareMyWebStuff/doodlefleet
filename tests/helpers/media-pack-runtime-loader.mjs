export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/media-packs/runtime" || specifier.endsWith("/lib/media-packs/runtime.ts")) return nextResolve(new URL("./media-pack-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
