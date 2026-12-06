import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Brand and range | DoodleFleet", robots: { index: false, follow: false } };
async function BriefDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces[0];
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect("/workspaces/" + encodeURIComponent(workspace.id) + "/brand-range");
}
export default function BriefDestinationPage() {
  return <Suspense fallback={<p role="status" className="p-6">Opening Brand and range…</p>}><BriefDestination /></Suspense>;
}
