import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { getGovernanceService } from "@/lib/governance/runtime";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Activity and retention | DoodleFleet", robots: { index: false, follow: false } };
async function Entry() {
  const { user } = await requireWorkspacePageSession();
  const permitted = await getGovernanceService().navigation(user);
  const workspaces = (await listAccessibleWorkspaces(getDatabase(), user)).filter((row) => permitted.includes(row.id));
  const workspace = workspaces.find((row) => row.role === "owner") ?? workspaces[0];
  if (!workspace) notFound();
  return redirect(`/workspaces/${workspace.id}/activity`);
}
export default function ActivityEntry() { return <Suspense fallback={<p role="status" className="p-6">Opening workspace activity...</p>}><Entry /></Suspense>; }
