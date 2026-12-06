import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SocialPublicationPage } from "@/components/social-posts/presentation";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Posting and responses | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; entryId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, entryId } = await params;
  const result = await (async () => {
    try { return { data: await getSocialPostService().get(user, workspaceId, entryId), entry: await getContentCalendarService().getEntry(user, workspaceId, entryId) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; }
  })();
  return <SocialPublicationPage data={result.data} entry={result.entry} now={new Date().toISOString()} />;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading posting and responses...</p>}><Content {...props} /></Suspense>; }
