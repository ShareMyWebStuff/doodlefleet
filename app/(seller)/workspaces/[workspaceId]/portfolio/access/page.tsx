import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { PortfolioError } from "@/lib/portfolio/workflow-policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { PortfolioAccessView } from "@/components/portfolio/presentation";
export const metadata = { title: "Portfolio access | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Access({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const data = await (async () => { try { return await getPortfolioService().grants(user, workspaceId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof PortfolioError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <PortfolioAccessView data={data} />;
}
export default function AccessPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking portfolio permissions...</p>}><Access {...props} /></Suspense>; }
