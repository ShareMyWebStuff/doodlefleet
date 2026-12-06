import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ImpactCreationView } from "@/components/catalogue-impact/presentation";
import { getCatalogueImpactService } from "@/lib/catalogue-impact/runtime";
import { CatalogueImpactError, IMPACT_SOURCE_KINDS, type ImpactSourceKind } from "@/lib/catalogue-impact/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Catalogue change impact | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ sourceKind?: string | string[]; sourceId?: string | string[]; operation?: string | string[]; replacementId?: string | string[] }> };
async function Impact({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if (typeof query.sourceKind !== "string" || typeof query.sourceId !== "string" || !IMPACT_SOURCE_KINDS.includes(query.sourceKind as ImpactSourceKind) || Array.isArray(query.operation) || Array.isArray(query.replacementId)) notFound();
  const data = await (async () => { try { return await getCatalogueImpactService().options(user, workspaceId, query.sourceKind as ImpactSourceKind, query.sourceId! as string); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof CatalogueImpactError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <ImpactCreationView data={data} operation={query.operation} replacementId={query.replacementId} />;
}
export default function CatalogueImpactPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading source versions and their dependencies...</p>}><Impact {...props} /></Suspense>; }
