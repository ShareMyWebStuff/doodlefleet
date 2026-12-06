import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NotificationPreferencesForm } from "@/components/operational-alerts/preferences-form";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Notification preferences | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const data = await (async () => { try { return await getOperationalAlertService().preferences(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Settings</p><h1 className="mt-2 text-3xl font-semibold">Notification preferences</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><nav aria-label="Notification workspaces" className="my-5 flex flex-wrap gap-3">{workspaces.map((workspace) => <Link key={workspace.id} href={`/workspaces/${workspace.id}/settings/notifications`} prefetch={false} aria-current={workspace.id === workspaceId ? "page" : undefined} className={artworkLink + " min-h-11 rounded border px-3 py-2 aria-[current]:bg-accent"}>{workspace.name}</Link>)}</nav><Link href={`/workspaces/${workspaceId}/jobs#operational-alerts`} prefetch={false} className={artworkLink}>Open Jobs and alerts</Link>{data.access.role === "owner" && <Link href={`/settings/people?workspace=${workspaceId}`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>People and permissions</Link>}<section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Your operational email</h2><p className="mt-3 text-sm">Email is opt-in for each workspace and alert type. In-app alerts always remain visible for records you can access. Preferences never grant access to a shop, order or approval.</p><p className="mt-3 text-sm">Messages contain a safe issue category and a protected DoodleFleet link. Buyer details and credentials are excluded. Current access and your latest preferences are checked again before queued delivery.</p><NotificationPreferencesForm key={workspaceId} data={data} /></section></main>;
}
export default function NotificationPreferencesPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading your workspace notification preferences...</p>}><Content {...props} /></Suspense>; }
