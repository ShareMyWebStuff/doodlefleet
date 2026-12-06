import { Suspense } from "react";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { PaidWorkspaceContent } from "@/components/paid-campaigns/presentation";
import { getDatabase } from "@/lib/db";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Paid campaigns | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => { try { return await getPaidCampaignService().list(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Paid campaigns</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Agree an exact test and budget before launching externally. Record spend and actual contribution, then follow assigned review work. DoodleFleet makes no ad purchases.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="paid-campaigns" /><PaidWorkspaceContent data={data} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading paid campaigns...</p>}><Content {...props} /></Suspense>; }
