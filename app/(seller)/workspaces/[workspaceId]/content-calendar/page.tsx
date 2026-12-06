import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { ContentCalendar } from "@/components/content-calendar/presentation";
export const metadata = { title: "Content calendar | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function CalendarPageContent({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const result = await (async () => {
    try { return { data: await getContentCalendarService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; }
  })();
  return <ContentCalendar data={result.data} workspaces={result.workspaces} actor={user} />;
}
export default function CalendarPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Content calendar...</p>}><CalendarPageContent {...props} /></Suspense>; }
