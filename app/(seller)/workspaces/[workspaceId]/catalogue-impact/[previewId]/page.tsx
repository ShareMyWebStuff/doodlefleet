import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ImpactDetailView } from "@/components/catalogue-impact/presentation";
import { getCatalogueImpactService } from "@/lib/catalogue-impact/runtime";
import { CatalogueImpactError } from "@/lib/catalogue-impact/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Catalogue change impact | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; previewId: string }> };
async function Impact({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, previewId } = await params;
  const data = await (async () => { try { return await getCatalogueImpactService().get(user, workspaceId, previewId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof CatalogueImpactError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <ImpactDetailView data={data} />;
}
export default function CatalogueImpactPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading source versions and their dependencies...</p>}><Impact {...props} /></Suspense>; }
