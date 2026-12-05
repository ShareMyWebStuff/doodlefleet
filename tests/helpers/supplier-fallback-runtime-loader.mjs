export async function resolve(specifier, context, nextResolve) {
  const modules = {
    "@/lib/supplier-fallback/runtime": "./supplier-fallback-runtime.ts",
    "@/lib/supplier-orders/runtime": "./supplier-orders-runtime.ts",
    "@/lib/order-readiness/runtime": "./order-readiness-runtime.ts",
    "@/lib/suppliers/runtime": "./supplier-runtime.ts",
    "@/lib/supplier-connections/runtime": "./supplier-connection-runtime.ts",
  };
  if (["./runtime", "./runtime.ts"].includes(specifier) && context.parentURL?.includes("/lib/supplier-fallback/")) return nextResolve(new URL("./supplier-fallback-runtime.ts", import.meta.url).href, context);
  for (const [name, path] of Object.entries(modules)) if (specifier === name || specifier.endsWith(name.slice(1) + ".ts")) return nextResolve(new URL(path, import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
