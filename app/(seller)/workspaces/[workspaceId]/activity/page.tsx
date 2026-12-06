import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ActivityView } from "@/components/governance/presentation";
import { getGovernanceService } from "@/lib/governance/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Activity and retention | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Content({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params, filters = await searchParams;
  const data = await (async () => { try { return await getGovernanceService().list(user, workspaceId, filters); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <ActivityView data={data} />;
}
export default function ActivityPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading workspace activity...</p>}><Content {...props} /></Suspense>; }
