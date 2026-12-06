import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PeopleForm } from "@/components/seller/people-form";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getInvitationService } from "@/lib/workspaces/runtime";

export const metadata = { title: "People and permissions | DoodleFleet", robots: { index: false, follow: false } };
const inputClass = "mt-2 h-12 w-full rounded-lg border border-input bg-background px-3 text-base";

async function PeopleSettings({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  const workspaceId = (await searchParams).workspace ?? workspaces.find((workspace) => workspace.ownerId === user.id)?.id;
  if (!workspaceId) return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
    <h1 className="text-3xl font-semibold">People and permissions</h1>
    <p className="mt-4">Only a workspace owner can manage people. Open an authorised workspace below.</p>
    <WorkspacePicker workspaces={workspaces} activeId="" userId={user.id} platformRole={user.role} />
  </main>;
  const people = await (async () => {
    try { return await getInvitationService().people(user, workspaceId); }
    catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-sm font-medium text-primary">Settings</p>
      <h1 className="mt-3 text-3xl font-semibold">People and permissions</h1>
      <p className="mt-3 font-medium [overflow-wrap:anywhere]">{people.workspace.name}</p>
      <p className="mt-2 text-muted-foreground [overflow-wrap:anywhere]">Owner: {people.owner.name} ({people.owner.email})</p>
      <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} />
      <Link href={`/workspaces/${workspaceId}`} prefetch={false} className="font-medium text-primary underline underline-offset-4">Open workspace drafts</Link>
      <Link href={`/workspaces/${workspaceId}/settings/notifications`} prefetch={false} className="ml-5 inline-block font-medium text-primary underline underline-offset-4">Notification preferences</Link>
      <Link href={`/workspaces/${workspaceId}/service-cover`} prefetch={false} className="ml-5 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Service cover authorisations</Link>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-6" aria-labelledby="invite-heading">
          <h2 id="invite-heading" className="text-xl font-semibold">Invite a person</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Operators can view, create and edit drafts. Reviewers can view drafts. Only you can manage people. These grants exclude publishing, spending, refunds, shop credentials, buyers and orders.</p>
          <div className="mt-5"><PeopleForm workspaceId={workspaceId} intent="invite" label="Send invitation">
            <label className="block text-sm font-medium" htmlFor="invite-email">Email<input id="invite-email" type="email" name="email" required maxLength={254} className={inputClass} /></label>
            <label className="block text-sm font-medium" htmlFor="invite-role">Workspace role<select id="invite-role" name="role" className={inputClass} defaultValue="operator"><option value="operator">Operator — create and edit drafts</option><option value="reviewer">Reviewer — view drafts</option></select></label>
          </PeopleForm></div>
        </section>
        <section className="min-w-0 rounded-xl border bg-card p-6" aria-labelledby="members-heading">
          <h2 id="members-heading" className="text-xl font-semibold">Active members</h2>
          <p className="mt-4 font-medium [overflow-wrap:anywhere]">{people.owner.name} · Owner</p>
          <p className="mt-1 text-sm text-muted-foreground">The workspace owner cannot be removed here.</p>
          <ul className="mt-4 divide-y">{people.members.map((member) => <li key={member.userId} className="space-y-3 py-4">
            <p className="font-medium [overflow-wrap:anywhere]">{member.user.name} · {member.role}</p><p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{member.user.email}</p>
            <PeopleForm workspaceId={workspaceId} intent="revoke" id={member.userId} label={`Revoke ${member.user.name}'s access`} />
          </li>)}</ul>
          {!people.members.length && <p className="mt-4 text-muted-foreground">No delegated members yet.</p>}
        </section>
      </div>
      <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="invitations-heading">
        <h2 id="invitations-heading" className="text-xl font-semibold">Invitations</h2>
        <p className="mt-2 text-sm text-muted-foreground">Links expire after seven days. Resending replaces the old link; acceptance always requires the invited, verified email.</p>
        <ul className="mt-4 divide-y">{people.invitations.map((invitation) => <li key={invitation.id} className="space-y-3 py-5">
          <p className="font-medium [overflow-wrap:anywhere]">{invitation.email} · {invitation.role}</p>
          <p className="text-sm text-muted-foreground">{invitation.status} · Email: {invitation.deliveryStatus} · Expires {invitation.expiresAt.toISOString().replace("T", " ").slice(0, 16)} UTC</p>
          {(invitation.status === "pending" || invitation.status === "expired") && <div className="flex flex-wrap gap-4">
            <PeopleForm workspaceId={workspaceId} intent="resend" id={invitation.id} label={invitation.deliveryStatus === "failed" ? "Retry email / resend" : "Resend"} />
            <PeopleForm workspaceId={workspaceId} intent="cancel" id={invitation.id} label="Cancel invitation" />
          </div>}
        </li>)}</ul>
        {!people.invitations.length && <p className="mt-4 text-muted-foreground">No invitations yet.</p>}
      </section>
    </main>
  );
}

export default function PeoplePage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading permissions…</p>}><PeopleSettings searchParams={searchParams} /></Suspense>;
}
