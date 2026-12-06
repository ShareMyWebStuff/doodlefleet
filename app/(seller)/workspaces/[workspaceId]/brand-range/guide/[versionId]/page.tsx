import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BrandGuideDetail } from "@/components/brand-guides/presentation";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Merchant brand guide | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; versionId: string }> };
async function Guide({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, versionId } = await params;
  const data = await (async () => {
    try { return { result: await getBrandGuideService().get(user, workspaceId, versionId) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  return <BrandGuideDetail data={data.result} />;
}
export default function GuidePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading merchant brand guide...</p>}><Guide {...props} /></Suspense>; }
