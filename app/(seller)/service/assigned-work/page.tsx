import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AssignedClientWorkView } from "@/components/assigned-client-work/presentation";
import { getAssignedClientWorkService } from "@/lib/assigned-client-work/runtime";
import { AssignedWorkError } from "@/lib/assigned-client-work/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Assigned client work | DoodleFleet", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
async function AssignedWork({ searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const data = await (async () => { try { return await getAssignedClientWorkService().list(user, await searchParams); } catch (error) { if (error instanceof AssignedWorkError || error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <AssignedClientWorkView data={data} />;
}
export default function AssignedClientWorkPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading assigned client work...</p>}><AssignedWork {...props} /></Suspense>; }
