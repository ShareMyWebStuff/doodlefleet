export async function resolve(specifier, context, nextResolve) {
  const storage = specifier === "@/lib/artwork/storage" || /\/lib\/artwork\/storage(?:\.ts)?$/u.test(specifier);
  if (storage && !context.parentURL?.endsWith("/render-worker-storage.ts")) return nextResolve(new URL("./render-worker-storage.ts", import.meta.url).href, context);
  return nextResolve(specifier, context);
}
