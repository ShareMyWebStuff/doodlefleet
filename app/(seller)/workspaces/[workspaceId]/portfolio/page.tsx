import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioWorkspaceChoices } from "@/lib/portfolio/pages";
import { PortfolioError } from "@/lib/portfolio/workflow-policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { PortfolioListView } from "@/components/portfolio/presentation";
export const metadata = { title: "Portfolio examples | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Examples({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const [data, options, choices] = await (async () => { try { return await Promise.all([getPortfolioService().list(user, workspaceId), getPortfolioService().options(user, workspaceId), portfolioWorkspaceChoices(user)]); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof PortfolioError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <PortfolioListView data={data} options={options} choices={choices} />;
}
export default function PortfolioPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening private portfolio examples...</p>}><Examples {...props} /></Suspense>; }
