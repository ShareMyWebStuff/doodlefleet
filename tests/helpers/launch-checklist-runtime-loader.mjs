export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/launch-checklists/runtime" || specifier.endsWith("/lib/launch-checklists/runtime.ts")) return nextResolve(new URL("./launch-checklist-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
