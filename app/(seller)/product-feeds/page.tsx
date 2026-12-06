import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Product feeds | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces.find((entry) => entry.role === "operator");
  return redirect(workspace ? `/workspaces/${workspace.id}/product-feeds` : user.role === "admin" ? "/admin" : "/dashboard");
}
export default function Page() { return <Suspense fallback={<p role="status" className="p-6">Opening product feeds...</p>}><Destination /></Suspense>; }
