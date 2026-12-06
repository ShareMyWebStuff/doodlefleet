import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Performance review | DoodleFleet", robots: { index: false, follow: false } };
async function Entry() {
  const { user } = await requireWorkspacePageSession();
  const ids = await getTransactionService().navigation(user), workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const selected = workspaces.find((workspace) => workspace.role === "owner" && ids.includes(workspace.id)) ?? workspaces.find((workspace) => ids.includes(workspace.id));
  if (selected) redirect(`/workspaces/${selected.id}/performance-reviews`);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Performance review</h1><p className="mt-4">Ask the merchant owner for financial reconciliation access to the relevant shop.</p><Link href="/dashboard" className="mt-4 inline-block text-primary underline">Return to Home</Link></main>;
}
export default function PerformanceEntry() { return <Suspense fallback={<p role="status" className="p-6">Opening performance reviews...</p>}><Entry /></Suspense>; }
