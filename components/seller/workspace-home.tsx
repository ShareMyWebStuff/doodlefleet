import Link from "next/link";
import { ArrowRight, FilePlus2, Flag, Store } from "lucide-react";
import { CreateListingForm } from "@/components/auth/create-listing-form";
import { MilestoneForm } from "@/components/seller/milestone-form";
import { WorkspaceDraftForm } from "@/components/seller/workspace-draft-form";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { Button } from "@/components/ui/button";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { HomeRecord } from "@/lib/workspaces/home";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/lib/workspaces/task-policy";

type Props = {
  home: HomeRecord; workspaces: WorkspaceAccess[]; user: { id: string; name: string; role?: string | null };
  isPersonal: boolean; milestoneOptions: { tasks: { id: string; title: string; status: string }[]; currentTaskId: string | null } | null;
};
const textLink = "inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]";

export function WorkspaceHome({ home, workspaces, user, isPersonal, milestoneOptions }: Props) {
  const { access, permissions, counts } = home;
  const workspacePath = `/workspaces/${access.id}`;
  const resume = home.recentDrafts[0];
  const summaries: { label: string; count: number }[] = [
    { label: permissions.canManageShop ? "Listings" : "Draft listings", count: counts.listings },
    ...(permissions.canManageShop ? [{ label: "Drafts", count: counts.drafts }] : []),
    ...(counts.tasks !== undefined ? [{ label: "Work items", count: counts.tasks }] : []),
    { label: "Approvals awaiting you", count: counts.approvals },
    ...(counts.shops !== undefined ? [{ label: "Shops", count: counts.shops }] : []),
    ...(counts.orders !== undefined ? [{ label: "Orders", count: counts.orders }] : []),
    ...(counts.connections !== undefined ? [{ label: "Shop connections", count: counts.connections }] : []),
  ];

  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 scroll-mt-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
    <p className="text-sm font-medium text-primary">{isPersonal ? "Personal workspace" : "Workspace Home"}</p>
    <h1 className="mt-2 text-3xl font-semibold tracking-tight">Home</h1>
    <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {access.name}{isPersonal ? " (personal)" : ""}</p>
    <p className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">Welcome, {user.name}.</p>
    <WorkspacePicker workspaces={workspaces} activeId={access.id} userId={user.id} platformRole={user.role} />

    {home.isEmpty && permissions.canCreateDraft && <section className="mb-6 rounded-2xl border border-primary/30 bg-card p-5 text-card-foreground sm:p-7" aria-labelledby="starting-heading">
      <h2 id="starting-heading" className="text-2xl font-semibold">Choose where to start</h2>
      <p className="mt-3 max-w-prose text-muted-foreground">{permissions.canManageShop ? "Start with a draft or save your local shop name. You can choose either first." : "Start with a title to create the first draft in this workspace."}</p>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <Button asChild className="min-h-12 gap-2 px-5 text-base"><a href="#create-draft"><FilePlus2 aria-hidden="true" />Start a draft</a></Button>
        {permissions.canManageShop && <Button asChild variant="secondary" className="min-h-12 gap-2 px-5 text-base"><Link href={`${workspacePath}/shops/setup`} prefetch={false}><Store aria-hidden="true" />Set up my shop</Link></Button>}
      </div>
    </section>}

    <div className={`grid items-start gap-5 ${permissions.canViewWork ? "lg:grid-cols-3" : ""}`}>
      <section className={`min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6 ${permissions.canViewWork ? "lg:col-span-2" : ""}`} aria-labelledby="attention-heading">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="attention-heading" className="text-xl font-semibold">Needs your attention</h2>{home.attentionCount > 0 && <span className="text-sm text-muted-foreground">{home.attentionCount} {home.attentionCount === 1 ? "action" : "actions"}</span>}</div>
        {home.attention.length ? <ol className="mt-4 divide-y">{home.attention.map((item, index) => <li key={`${item.kind}:${item.id}`} className="py-4 first:pt-1 last:pb-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium"><span className="rounded-full bg-secondary px-2 py-1 text-secondary-foreground">{item.kind === "approval" ? "Approval" : TASK_STATUS_LABELS[item.status as TaskStatus] ?? "Task"}</span>{index === 0 && <span className="text-primary">Next action</span>}{item.overdue && <span className="text-destructive">Overdue</span>}</div>
          <Link href={item.href} prefetch={false} className="mt-1 flex min-h-12 items-center justify-between gap-3 py-2 font-medium text-primary underline underline-offset-4"><span className="min-w-0 [overflow-wrap:anywhere]">{item.kind === "approval" ? item.approvalSubjectKind === "paid_campaign" ? "Review paid campaign: " : item.approvalSubjectKind === "marketing_email" ? "Review email: " : item.approvalSubjectKind === "campaign_entry" ? "Review calendar creative: " : "Review title: " : ""}{item.title}</span><ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>
          <p className="text-sm text-muted-foreground">{item.dueDate ? <>Due <time dateTime={item.dueDate}>{item.dueDate}</time></> : "No due date"}</p>
        </li>)}</ol> : <div className="mt-4 space-y-3">
          <p className="text-muted-foreground">Nothing needs your attention right now.</p>
          {resume ? <Link prefetch={false} href={`${workspacePath}/listings/${resume.id}`} className={textLink}>{permissions.canCreateDraft ? "Resume draft: " : "Open draft: "}{resume.title}</Link>
            : permissions.canCreateDraft ? <a href="#create-draft" className={textLink}>Start a draft</a> : <p className="text-sm text-muted-foreground">Accessible drafts and your authorised approval requests will appear here when available.</p>}
        </div>}
        {home.attentionCount > home.attention.length && <p className="mt-4 text-sm text-muted-foreground">Showing your next {home.attention.length} actions. Open My work or Approvals for the full lists.</p>}
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1">{permissions.canViewWork && <Link href={`${workspacePath}/work`} className={textLink} prefetch={false}>My work</Link>}<Link href={`${workspacePath}/approvals`} className={textLink} prefetch={false}>Approvals</Link></div>
      </section>

      {permissions.canViewWork && <section className="min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6" aria-labelledby="milestone-heading">
        <h2 id="milestone-heading" className="flex items-center gap-2 text-xl font-semibold"><Flag className="size-5 shrink-0 text-primary" aria-hidden="true" />Launch milestone</h2>
        {home.milestone ? <div className="mt-4"><Link href={home.milestone.href} prefetch={false} className={textLink}>{home.milestone.title}</Link><p className="mt-2 text-sm text-muted-foreground">{TASK_STATUS_LABELS[home.milestone.status as TaskStatus] ?? home.milestone.status}</p></div> : <p className="mt-4 text-muted-foreground">No launch milestone set</p>}
        {milestoneOptions && <details className="mt-4 border-t pt-4"><summary className="cursor-pointer py-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-4">{home.milestone ? "Change launch milestone" : "Set launch milestone"}</summary>
          {milestoneOptions.tasks.length ? <MilestoneForm key={`${access.id}:${milestoneOptions.currentTaskId ?? "none"}`} workspaceId={access.id} tasks={milestoneOptions.tasks} currentTaskId={milestoneOptions.currentTaskId} /> : <p className="mt-3 text-sm text-muted-foreground">Create a task in <Link href={`${workspacePath}/work`} className="text-primary underline underline-offset-4">My work</Link>, then designate it here.</p>}
        </details>}
      </section>}
    </div>

    <section className="mt-7" aria-labelledby="summary-heading"><h2 id="summary-heading" className="text-lg font-semibold">Workspace summary</h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{summaries.map(({ label, count }) => <div key={label} className="min-w-0 rounded-xl border bg-card p-4 text-card-foreground"><dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{label}</dt><dd className="mt-2 text-3xl font-semibold tabular-nums">{count}</dd></div>)}</dl>
    </section>

    <div className="mt-7 grid items-start gap-5 lg:grid-cols-2">
      <section id="your-listings" tabIndex={-1} className="min-w-0 scroll-mt-6 rounded-xl border bg-card p-5 text-card-foreground sm:p-6" aria-labelledby="drafts-heading">
        <Link href={`${workspacePath}/listings`} prefetch={false} className={textLink}>Open the searchable listing library</Link><h2 id="drafts-heading" className="text-xl font-semibold">Your listings</h2><p className="mt-2 text-sm text-muted-foreground">Recent drafts in {access.name}.</p>
        {home.recentDrafts.length ? <ul className="mt-4 divide-y">{home.recentDrafts.map((draft) => <li key={draft.id} className="py-3"><Link href={`${workspacePath}/listings/${draft.id}`} prefetch={false} className={textLink}>{draft.title}</Link><p className="mt-1 text-xs text-muted-foreground">Edited <time dateTime={draft.updatedAt.toISOString()}>{draft.updatedAt.toISOString().replace("T", " ").slice(0, 16)} UTC</time></p></li>)}</ul> : <p className="mt-4 text-muted-foreground">No drafts yet.</p>}
        {counts.drafts > home.recentDrafts.length && <p className="mt-4 text-sm text-muted-foreground">Showing the {home.recentDrafts.length} most recently edited of {counts.drafts} drafts.</p>}
      </section>
      {permissions.canCreateDraft && <section id="create-draft" tabIndex={-1} className="min-w-0 scroll-mt-6 rounded-xl border bg-card p-5 text-card-foreground sm:p-6" aria-labelledby="create-draft-heading">
        <h2 id="create-draft-heading" className="text-xl font-semibold">Create a draft</h2><p className="mt-2 text-sm text-muted-foreground">Save a title in {access.name} to start your next listing.</p>
        {isPersonal ? <CreateListingForm /> : <WorkspaceDraftForm workspaceId={access.id} workspaceName={access.name} />}
      </section>}
    </div>

    {permissions.canManageShop && <section className="mt-7 rounded-xl border bg-card p-5 text-card-foreground sm:p-6" aria-labelledby="shops-heading">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="shops-heading" className="text-xl font-semibold">Your local shops</h2><Link href={`${workspacePath}/shops/setup`} prefetch={false} className={textLink}>{home.shops.length ? "Add a local shop" : "Set up my shop"}</Link></div>
      {home.shops.length ? <ul className="mt-3 divide-y">{home.shops.map((shop) => <li key={shop.id} className="py-3 font-medium [overflow-wrap:anywhere]"><Link href={`${workspacePath}/shops/${shop.id}/setup`} prefetch={false} className={textLink}>{shop.name} — open shop setup</Link></li>)}</ul> : <p className="mt-3 text-muted-foreground">Save a local name whenever you are ready.</p>}
      {home.shops.length > 0 && <Link href={`${workspacePath}/shops`} prefetch={false} className={textLink}>View all shops</Link>}
      <p className="mt-3 text-sm text-muted-foreground">Marketplace authorisation is a later step.</p>
    </section>}
    {access.role === "owner" && <Link href={`/settings/people?workspace=${access.id}`} className={`${textLink} mt-5`}>Settings → People and permissions</Link>}
  </main>;
}
