import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioWorkspaceChoices } from "@/lib/portfolio/pages";
import { PortfolioError } from "@/lib/portfolio/workflow-policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { PortfolioDetailView } from "@/components/portfolio/presentation";
export const metadata = { title: "Private portfolio review | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; exampleId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Example({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, exampleId } = await params, query = await searchParams;
  if (Array.isArray(query.version)) notFound();
  const [data, options, choices] = await (async () => { try { return await Promise.all([getPortfolioService().get(user, workspaceId, exampleId, query.version ? { version: Number(query.version) } : {}), getPortfolioService().options(user, workspaceId), portfolioWorkspaceChoices(user)]); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof PortfolioError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <PortfolioDetailView data={data} options={options} choices={choices} />;
}
export default function ExamplePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening the exact portfolio version...</p>}><Example {...props} /></Suspense>; }
