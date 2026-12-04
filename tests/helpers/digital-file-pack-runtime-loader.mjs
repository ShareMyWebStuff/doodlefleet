export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/digital-file-packs/runtime" || specifier.endsWith("/lib/digital-file-packs/runtime.ts") || specifier === "@/lib/digital-file-packs/runtime-delivery" || specifier.endsWith("/lib/digital-file-packs/runtime-delivery.ts")) return nextResolve(new URL("./digital-file-pack-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
