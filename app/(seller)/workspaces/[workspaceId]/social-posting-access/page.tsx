import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SocialPostingAccessPage } from "@/components/social-posts/presentation";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Social-posting access | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => { try { return await getSocialPostService().access(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <SocialPostingAccessPage data={data} />;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading social-posting permissions...</p>}><Content {...props} /></Suspense>; }
