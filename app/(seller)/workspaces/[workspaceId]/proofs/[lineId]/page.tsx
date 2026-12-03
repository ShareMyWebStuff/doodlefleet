import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BuyerProofDetailView } from "@/components/buyer-proofs/detail";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Buyer proof | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; lineId: string }> };
async function Proof({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, lineId } = await params;
  const data = await (async () => { try { return await getBuyerProofService().getLine(user, workspaceId, lineId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <BuyerProofDetailView data={data} />;
}
export default function ProofPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening buyer proof...</p>}><Proof {...props} /></Suspense>; }
