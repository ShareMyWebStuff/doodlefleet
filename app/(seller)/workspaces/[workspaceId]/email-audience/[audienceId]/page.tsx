import { Suspense } from "react";
import { notFound } from "next/navigation";
import { EmailAudiencePage } from "@/components/marketing-email/presentation";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Audience permission records | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; audienceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, audienceId } = await params;
  const data = await (async () => { try { return await getMarketingEmailService().getAudience(user, workspaceId, audienceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <EmailAudiencePage data={data} />;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading audience permissions...</p>}><Content {...props} /></Suspense>; }
