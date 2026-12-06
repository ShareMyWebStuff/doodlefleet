import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Shop checks | DoodleFleet", robots: { index: false, follow: false } };
async function ChecklistDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces.find((entry) => entry.role === "reviewer");
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect("/workspaces/" + encodeURIComponent(workspace.id) + "/shop-checklists");
}
export default function ChecklistDestinationPage() {
  return <Suspense fallback={<p role="status" className="p-6">Opening Shop checks…</p>}><ChecklistDestination /></Suspense>;
}
