import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Jobs and alerts | DoodleFleet", robots: { index: false, follow: false } };
async function JobsDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession(); const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces[0];
  if (!workspace) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  redirect(`/workspaces/${workspace.id}/jobs`);
}
export default function JobsDestinationPage() { return <Suspense fallback={<p role="status" className="p-6">Opening Jobs and alerts…</p>}><JobsDestination /></Suspense>; }
