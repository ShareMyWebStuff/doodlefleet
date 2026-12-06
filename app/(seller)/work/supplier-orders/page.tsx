import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Supplier submissions | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> {
  const { user } = await requireWorkspacePageSession(); const ids = await getSupplierOrderService().navigation(user);
  if (!ids.length) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect(`/workspaces/${encodeURIComponent(ids[0])}/supplier-orders`);
}
export default function SupplierOrdersDestination() { return <Suspense fallback={<p role="status" className="p-6">Opening supplier submissions...</p>}><Destination /></Suspense>; }
