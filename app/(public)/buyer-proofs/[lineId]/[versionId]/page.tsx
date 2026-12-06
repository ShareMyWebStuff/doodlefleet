import { Suspense } from "react";
import { BuyerProofReview } from "@/components/buyer-proofs/buyer-review";
export const metadata = { title: "Review your print proof | DoodleFleet", robots: { index: false, follow: false }, referrer: "no-referrer" };
type Props = { params: Promise<{ lineId: string; versionId: string }> };
async function Review({ params }: Props) { const { lineId, versionId } = await params; return <BuyerProofReview key={lineId + versionId} lineId={lineId} versionId={versionId} />; }
export default function BuyerProofPage(props: Props) { return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6"><h1 className="mb-6 text-3xl font-semibold">Review your print proof</h1><Suspense fallback={<p role="status">Opening proof...</p>}><Review {...props} /></Suspense></main>; }
