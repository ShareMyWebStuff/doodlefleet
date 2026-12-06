import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Listing media packs | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> {
  const { user } = await requireWorkspacePageSession(); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces.find((entry) => entry.role === "operator");
  if (!workspace) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  redirect(`/workspaces/${workspace.id}/media-packs`);
}
export default function MediaDestination() { return <Suspense fallback={<p role="status" className="p-6">Opening listing media packs…</p>}><Destination /></Suspense>; }
