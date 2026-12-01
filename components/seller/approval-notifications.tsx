import Link from "next/link";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess } from "@/lib/workspaces/access";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export async function OwnerApprovalNotifications({ workspaceId }: { workspaceId: string }) {
  const { user } = await requireWorkspacePageSession();
  const database = getDatabase();
  const access = await getWorkspaceAccess(database, user, workspaceId);
  if (access.role !== "owner") return null;
  const notifications = await createApprovalRepository(database).notifications(user, workspaceId);
  if (!notifications.length) return null;
  return <section className="my-6 rounded-xl border bg-card p-5" aria-labelledby="approval-updates-heading">
    <h2 id="approval-updates-heading" className="text-lg font-semibold">Approval updates for the owner</h2>
    <ul className="mt-3 divide-y">{notifications.map((notification) => <li key={notification.id} className="py-3">
      <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals/${notification.approvalRequestId}`} className="text-primary underline underline-offset-4 [overflow-wrap:anywhere]">{notification.message}</Link>
      <p className="mt-2 text-xs text-muted-foreground"><time dateTime={notification.createdAt.toISOString()}>{notification.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC</time></p>
    </li>)}</ul>
  </section>;
}
