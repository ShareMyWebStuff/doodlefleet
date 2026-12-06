import { BrandGuideWorkContext } from "@/components/brand-guides/context";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SeoSuggestionView } from "@/components/seo-review/presentation";
import { getSeoReviewService } from "@/lib/seo-review/runtime";
import { SeoReviewError } from "@/lib/seo-review/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Review proposed listing copy | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string; suggestionId: string }> };
async function Suggestion({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId, suggestionId } = await params;
  const data = await (async () => { try { return await getSeoReviewService().getSuggestion(user, workspaceId, listingId, suggestionId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof SeoReviewError) && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <SeoSuggestionView data={data} brandGuide={<BrandGuideWorkContext actor={user} workspaceId={workspaceId} subjectKind="listing" subjectId={listingId} canAdopt />} />;
}
export default function SeoSuggestionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the recorded copy proposal...</p>}><Suggestion {...props} /></Suspense>; }
