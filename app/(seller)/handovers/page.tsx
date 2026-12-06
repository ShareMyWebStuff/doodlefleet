import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { getHandoverService } from "@/lib/handover/runtime";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Exports and handover | DoodleFleet", robots: { index: false, follow: false } };
async function Entry() {
  const { user } = await requireWorkspacePageSession(), permitted = await getHandoverService().navigation(user);
  const workspaces = (await listAccessibleWorkspaces(getDatabase(), user)).filter((row) => permitted.includes(row.id));
  const workspace = workspaces.find((row) => row.role === "owner") ?? workspaces[0];
  if (workspace) redirect(`/workspaces/${workspace.id}/handovers`);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Exports and handover</h1><p className="mt-4">Ask the workspace owner for explicit handover authority.</p><Link href="/dashboard" className="mt-4 inline-block text-primary underline">Return to Home</Link></main>;
}
export default function HandoverEntryPage() { return <Suspense fallback={<p role="status" className="p-6">Opening workspace handover...</p>}><Entry /></Suspense>; }
