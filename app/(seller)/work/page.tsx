import { Suspense } from "react";
import { redirect } from "next/navigation";

import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "My work | DoodleFleet", robots: { index: false, follow: false } };

async function WorkDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((entry) => entry.role === "owner")
    ?? workspaces.find((entry) => entry.role === "operator");
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect(`/workspaces/${workspace.id}/work`);
}

export default function WorkPage() {
  return <Suspense fallback={<p role="status" className="p-6">Opening My work…</p>}><WorkDestination /></Suspense>;
}
