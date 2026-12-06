import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "All orders | DoodleFleet", robots: { index: false, follow: false } };
async function OrdersDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner");
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect(`/workspaces/${encodeURIComponent(workspace.id)}/orders`);
}
export default function OrdersDestinationPage() {
  return <Suspense fallback={<p role="status" className="p-6">Opening All orders...</p>}><OrdersDestination /></Suspense>;
}
