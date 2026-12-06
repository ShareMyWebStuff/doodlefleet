import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Mockup templates | DoodleFleet", robots: { index: false, follow: false } };
async function Destination(): Promise<never> { const { user } = await requireWorkspacePageSession(); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); const workspace = workspaces.find((entry) => entry.role === "owner") ?? workspaces.find((entry) => entry.role === "operator"); if (!workspace) redirect(user.role === "admin" ? "/admin" : "/dashboard"); redirect(`/workspaces/${workspace.id}/mockup-templates`); }
export default function MockupDestination() { return <Suspense fallback={<p role="status" className="p-6">Opening Mockup templates…</p>}><Destination /></Suspense>; }
