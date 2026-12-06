import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { EntryDetail } from "@/components/content-calendar/presentation";
export const metadata = { title: "Content calendar | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; entryId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function CalendarPageContent({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, entryId } = await params;
  const query = await searchParams;
  if (Array.isArray(query.revision)) notFound();
  const revision = query.revision === undefined ? undefined : Number(query.revision);
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) notFound();
  const result = await (async () => {
    try { return { data: await getContentCalendarService().getEntry(user, workspaceId, entryId, revision === undefined ? {} : { revision }) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; }
  })();
  return <EntryDetail data={result.data} />;
}
export default function CalendarPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Content calendar...</p>}><CalendarPageContent {...props} /></Suspense>; }
