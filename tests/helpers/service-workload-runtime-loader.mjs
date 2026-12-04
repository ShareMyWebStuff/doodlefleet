export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/service-workload/runtime" || specifier.endsWith("/lib/service-workload/runtime.ts")) return nextResolve(new URL("./service-workload-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/service-workload/cover-runtime" || specifier.endsWith("/lib/service-workload/cover-runtime.ts")) return nextResolve(new URL("./service-workload-cover-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/service-invoices/runtime" || specifier.endsWith("/lib/service-invoices/runtime.ts")) return nextResolve(new URL("./service-invoice-runtime.ts", import.meta.url).href, context);
  if (specifier === "@/lib/assigned-client-work/runtime" || specifier.endsWith("/lib/assigned-client-work/runtime.ts")) return nextResolve(new URL("./assigned-client-work-runtime.ts", import.meta.url).href, context);
  if (!context.parentURL?.endsWith("/service-workload-task-runtime.ts") && (specifier === "@/lib/workspaces/tasks" || specifier.endsWith("/lib/workspaces/tasks.ts"))) return nextResolve(new URL("./service-workload-task-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
