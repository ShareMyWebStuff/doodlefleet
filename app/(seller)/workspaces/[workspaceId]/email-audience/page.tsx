import { Suspense } from "react";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { EmailWorkspaceContent } from "@/components/marketing-email/presentation";
import { getDatabase } from "@/lib/db";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Email audience and campaigns | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => { try { return await getMarketingEmailService().list(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Email audience</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Invite people to choose optional merchant emails, review a campaign, and honour current withdrawals before sending. Buyer and order imports remain separate.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="email-audience" /><EmailWorkspaceContent data={data} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading email audiences...</p>}><Content {...props} /></Suspense>; }
