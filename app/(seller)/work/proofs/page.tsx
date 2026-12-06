import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Proof queue | DoodleFleet", robots: { index: false, follow: false } };
async function ProofsDestination(): Promise<never> {
  const { user } = await requireWorkspacePageSession();
  const workspace = (await listAccessibleWorkspaces(getDatabase(), user)).find((entry) => entry.role === "owner");
  if (!workspace) return redirect(user.role === "admin" ? "/admin" : "/dashboard");
  return redirect(`/workspaces/${encodeURIComponent(workspace.id)}/proofs`);
}
export default function ProofsDestinationPage() { return <Suspense fallback={<p role="status" className="p-6">Opening Proof queue...</p>}><ProofsDestination /></Suspense>; }
