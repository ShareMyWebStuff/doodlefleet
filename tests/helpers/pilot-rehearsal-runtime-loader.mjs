const fixtures = new Set(["listings", "listing-publication", "etsy-publishing", "etsy-receipts", "order-readiness", "buyer-proofs", "supplier-orders", "supplier-tracking", "order-cancellations", "transactions", "launch-checklists", "pilot-runs"]);

export async function resolve(specifier, context, nextResolve) {
  const match = specifier.match(/(?:@\/lib|\/lib)\/([^/]+)\/runtime(?:\.ts)?$/u);
  if (match && fixtures.has(match[1])) return nextResolve(new URL("./pilot-rehearsal-runtime.ts", import.meta.url).href, context);
  return nextResolve(specifier === "next/navigation" ? "next/dist/client/components/navigation.react-server.js" : specifier, context);
}
