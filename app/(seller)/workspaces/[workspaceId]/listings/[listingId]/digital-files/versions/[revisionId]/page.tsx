import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DigitalPackView } from "@/components/digital-file-packs/presentation";
import { getDigitalFilePackService } from "@/lib/digital-file-packs/runtime";
import { DigitalFilePackError } from "@/lib/digital-file-packs/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Digital file packs | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string; revisionId: string }> };
async function Digital({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId, revisionId } = await params;
  const data = await (async () => { try { return await getDigitalFilePackService().version(user, workspaceId, listingId, revisionId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof DigitalFilePackError) && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <DigitalPackView data={data} historical={true} />;
}
export default function DigitalFilePackPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the exact digital files...</p>}><Digital {...props} /></Suspense>; }
