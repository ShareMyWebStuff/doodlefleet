import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Your listings | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> {
  const { user } = await requireWorkspacePageSession(); const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspace = workspaces.find((item) => item.role === "owner") ?? workspaces[0];
  if (!workspace) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  redirect(`/workspaces/${workspace.id}/listings`);
}
export default function ListingsDestination() { return <Suspense fallback={<p role="status" className="p-6">Opening your listing library…</p>}><Destination /></Suspense>; }
