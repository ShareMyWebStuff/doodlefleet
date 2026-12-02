export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/listing-publication/runtime" || specifier.endsWith("/lib/listing-publication/runtime.ts")) return nextResolve(new URL("./listing-publication-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/listings/runtime" || specifier.endsWith("/lib/listings/runtime.ts")) return nextResolve(new URL("./listing-editor-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
