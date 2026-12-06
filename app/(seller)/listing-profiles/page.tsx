import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Listing profiles | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> {
  const { user } = await requireWorkspacePageSession(); const choices = (await listAccessibleWorkspaces(getDatabase(), user)).filter((workspace) => workspace.role === "owner" || workspace.role === "operator");
  const workspace = choices.find((item) => item.role === "owner") ?? choices[0];
  if (!workspace) redirect(user.role === "admin" ? "/admin" : "/dashboard");
  redirect(`/workspaces/${workspace.id}/listing-profiles`);
}
export default function ListingProfilesDestination() { return <Suspense fallback={<p role="status" className="p-6">Opening listing profiles...</p>}><Destination /></Suspense>; }
