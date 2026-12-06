import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RetentionView } from "@/components/governance/presentation";
import { getGovernanceService } from "@/lib/governance/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Retention controls | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const data = await (async () => { try { return await getGovernanceService().retention(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <RetentionView data={data} />;
}
export default function RetentionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading retention policies and results...</p>}><Content {...props} /></Suspense>; }
