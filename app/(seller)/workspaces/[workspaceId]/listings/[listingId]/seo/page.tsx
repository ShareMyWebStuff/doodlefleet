import { BrandGuideWorkContext } from "@/components/brand-guides/context";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SeoListingReviewView } from "@/components/seo-review/presentation";
import { getSeoReviewService } from "@/lib/seo-review/runtime";
import { SeoReviewError } from "@/lib/seo-review/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "SEO review | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string }> };
async function Seo({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId } = await params;
  const data = await (async () => { try { return await getSeoReviewService().get(user, workspaceId, listingId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof SeoReviewError) && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <SeoListingReviewView data={data} brandGuide={<BrandGuideWorkContext actor={user} workspaceId={workspaceId} subjectKind="listing" subjectId={listingId} canAdopt />} />;
}
export default function SeoReviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading SEO research and proposals...</p>}><Seo {...props} /></Suspense>; }
