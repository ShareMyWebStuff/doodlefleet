import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
async function Entry() {
  const { user } = await requireWorkspacePageSession(), ids = await getCustomerCaseService().navigation(user), workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const selected = workspaces.find((item) => item.role === "owner" && ids.includes(item.id)) ?? workspaces.find((item) => ids.includes(item.id));
  if (selected) redirect(`/workspaces/${selected.id}/customer-cases`);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Customer cases</h1><p className="mt-4">Ask a workspace owner for a shop customer-case grant. A named replacement reviewer can open their request from Approvals.</p><Link href="/approvals" className="mt-4 inline-block text-primary underline">Open Approvals</Link></main>;
}
export default function CustomerCasesEntry() { return <Suspense fallback={<p role="status" className="p-6">Opening customer cases...</p>}><Entry /></Suspense>; }
