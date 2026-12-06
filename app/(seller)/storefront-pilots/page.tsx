import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Owned storefront | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> { const { user } = await requireWorkspacePageSession(); const choices = await listAccessibleWorkspaces(getDatabase(), user); const workspace = choices.find((entry) => entry.role === "owner") ?? choices.find((entry) => entry.role === "operator"); return redirect(workspace ? `/workspaces/${workspace.id}/storefront-pilots` : user.role === "admin" ? "/admin" : "/dashboard"); }
export default function Page() { return <Suspense fallback={<p role="status" className="p-6">Opening Owned storefronts...</p>}><Destination /></Suspense>; }
