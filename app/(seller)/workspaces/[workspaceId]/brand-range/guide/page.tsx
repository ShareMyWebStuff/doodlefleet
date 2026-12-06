import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BrandGuideLibrary } from "@/components/brand-guides/presentation";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";

export const metadata = { title: "Merchant brand guide | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Guide({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => {
    try { return { result: await getBrandGuideService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  return <BrandGuideLibrary data={data.result} workspaces={data.workspaces} userId={user.id} platformRole={user.role} />;
}
export default function GuidePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading merchant brand guide...</p>}><Guide {...props} /></Suspense>; }
