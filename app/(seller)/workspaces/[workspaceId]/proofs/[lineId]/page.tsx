import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ReadOnlyBuyerProof } from "@/components/buyer-proofs/read-only";
import { BuyerProofDetailView } from "@/components/buyer-proofs/detail";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Buyer proof | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; lineId: string }>; searchParams?: Promise<{ deskReturnTo?: string | string[] }> };
async function Proof({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, lineId } = await params;
  const data = await (async () => { try { return await getBuyerProofService().getLine(user, workspaceId, lineId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const returnTo = (await searchParams)?.deskReturnTo;
  if (data.readOnly) return <ReadOnlyBuyerProof data={data} returnTo={returnTo} />;
  const viewers = data.currentVersionId ? await getBuyerProofService().viewers(user, workspaceId, lineId) : undefined;
  return <BuyerProofDetailView data={data} returnTo={returnTo} viewers={viewers} />;
}
export default function ProofPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening buyer proof...</p>}><Proof {...props} /></Suspense>; }
