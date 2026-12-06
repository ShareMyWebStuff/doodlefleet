import { Suspense } from "react";
import { redirect } from "next/navigation";

import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Approvals | DoodleFleet", robots: { index: false, follow: false } };

async function ApprovalDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces[0];
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect(`/workspaces/${workspace.id}/approvals`);
}

export default function ApprovalsPage() {
  return <Suspense fallback={<p role="status" className="p-6">Opening approvals…</p>}><ApprovalDestination /></Suspense>;
}
