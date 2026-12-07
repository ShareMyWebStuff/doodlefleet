import Link from "next/link";
import { ArrowRight, Flag, Store } from "lucide-react";
import { CreateListingForm } from "@/components/auth/create-listing-form";
import { MilestoneForm } from "@/components/seller/milestone-form";
import { WorkspaceDraftForm } from "@/components/seller/workspace-draft-form";
import { Button } from "@/components/ui/button";
import type { HomeRecord } from "@/lib/workspaces/home";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/lib/workspaces/task-policy";

type Props = {
  home: HomeRecord; user: { id: string; name: string; role?: string | null };
  isPersonal: boolean; milestoneOptions: { tasks: { id: string; title: string; status: string }[]; currentTaskId: string | null } | null;
  shopEntry?: { hasConnectedShop: boolean };
};
const textLink = "inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]";
const card = "min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6";

export function WorkspaceHome({ home, user, isPersonal, milestoneOptions, shopEntry }: Props) {
  const { access, permissions, counts } = home;
  const firstRun = home.isEmpty && permissions.canCreateDraft;
  const workspacePath = `/workspaces/${access.id}`;
  const summaries = [
    { label: permissions.canManageShop ? "Listings" : "Draft listings", count: counts.listings },
    ...(permissions.canManageShop ? [{ label: "Drafts", count: counts.drafts }] : []),
    ...(counts.tasks !== undefined ? [{ label: "Work items", count: counts.tasks }] : []),
    { label: "Approvals awaiting you", count: counts.approvals },
    ...(counts.shops !== undefined ? [{ label: "Shops", count: counts.shops }] : []),
    ...(counts.orders !== undefined ? [{ label: "Orders", count: counts.orders }] : []),
    ...(counts.connections !== undefined ? [{ label: "Shop connections", count: counts.connections }] : []),
  ].filter(({ count }) => count > 0);

  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 scroll-mt-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
    <p className="text-sm font-medium text-primary">{isPersonal ? "Personal workspace" : "Workspace Home"}</p>
    <h1 className="mt-2 text-3xl font-semibold tracking-tight">Home</h1>
    <p className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">Welcome, {user.name}.</p>

    {permissions.canManageShop && shopEntry && !shopEntry.hasConnectedShop && <section className={`${card} mt-7 border-primary/30`} aria-labelledby="shop-start-heading">
      <h2 id="shop-start-heading" className="text-2xl font-semibold">Do you already have a shop?</h2>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">Connect your existing Etsy shop to see its listings, or prepare a new shop in DoodleFleet.</p>
      <div className="mt-5 flex flex-wrap gap-3"><Button asChild className="min-h-11"><Link href={`${workspacePath}/shops/connect`} prefetch={false}>Connect my Etsy shop</Link></Button><Button asChild variant="outline" className="min-h-11"><Link href={`${workspacePath}/shops/setup`} prefetch={false}>Set up a new shop</Link></Button></div>
      <p className="mt-4 text-sm text-muted-foreground">You can also <Link href="#create-draft" className={textLink}>start a local draft</Link> while you prepare your shop.</p>
    </section>}

    {!firstRun && home.attention.length > 0 && <section key="attention" className={`${card} mt-7`} aria-labelledby="attention-heading">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="attention-heading" className="text-xl font-semibold">Needs your attention</h2><span className="text-sm text-muted-foreground">{home.attentionCount} {home.attentionCount === 1 ? "action" : "actions"}</span></div>
      <ol className="mt-4 divide-y">{home.attention.map((item, index) => <li key={`${item.kind}:${item.id}`} className="py-4 first:pt-1 last:pb-0">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium"><span className="rounded-full bg-secondary px-2 py-1 text-secondary-foreground">{item.kind === "approval" ? "Approval" : TASK_STATUS_LABELS[item.status as TaskStatus] ?? "Task"}</span>{index === 0 && <span className="text-primary">Next action</span>}{item.overdue && <span className="text-destructive">Overdue</span>}</div>
        <Link href={item.href} prefetch={false} className="mt-1 flex min-h-12 items-center justify-between gap-3 py-2 font-medium text-primary underline underline-offset-4"><span className="min-w-0 [overflow-wrap:anywhere]">{item.kind === "approval" ? item.approvalSubjectKind === "paid_campaign" ? "Review paid campaign: " : item.approvalSubjectKind === "marketing_email" ? "Review email: " : item.approvalSubjectKind === "campaign_entry" ? "Review calendar creative: " : "Review title: " : ""}{item.title}</span><ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>
        <p className="text-sm text-muted-foreground">{item.dueDate ? <>Due <time dateTime={item.dueDate}>{item.dueDate}</time></> : "No due date"}</p>
      </li>)}</ol>
      {home.attentionCount > home.attention.length && <p className="mt-4 text-sm text-muted-foreground">Showing your next {home.attention.length} actions. Open My work or Approvals for the full lists.</p>}
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1">{permissions.canViewWork && <Link href={`${workspacePath}/work`} className={textLink} prefetch={false}>My work</Link>}<Link href={`${workspacePath}/approvals`} className={textLink} prefetch={false}>Approvals</Link></div>
    </section>}

    {!firstRun && home.recentDrafts.length > 0 && <section key="in-progress" id="your-listings" tabIndex={-1} className={`${card} mt-7 scroll-mt-6`} aria-labelledby="in-progress-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1"><h2 id="in-progress-heading" className="text-xl font-semibold">In progress</h2><Link href={`${workspacePath}/listings`} prefetch={false} className={textLink}>Open listing library</Link></div>
      <ul className="mt-3 divide-y">{home.recentDrafts.map((draft) => <li key={draft.id} data-draft-id={draft.id} className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
        <div className="min-w-0"><h3 className="font-semibold [overflow-wrap:anywhere]">{draft.title}</h3><p className="mt-1 text-xs text-muted-foreground">Draft · Edited <time dateTime={draft.updatedAt.toISOString()}>{draft.updatedAt.toISOString().replace("T", " ").slice(0, 16)} UTC</time></p></div>
        <Link href={`${workspacePath}/listings/${draft.id}`} prefetch={false} aria-label={`${permissions.canCreateDraft ? "Continue editing" : "View draft"}: ${draft.title}`} className={`${textLink} shrink-0`}>{permissions.canCreateDraft ? "Continue editing" : "View draft"}</Link>
      </li>)}</ul>
      {counts.drafts > home.recentDrafts.length && <p className="mt-3 text-sm text-muted-foreground">Showing the {home.recentDrafts.length} most recently edited of {counts.drafts} drafts.</p>}
    </section>}

    {/* Keep the same keyed section and form across the first save. The action's
        fresh Home data inserts In progress above it without losing its live region. */}
    {permissions.canCreateDraft && <section key="create-draft" id="create-draft" tabIndex={-1} className={`${card} mt-7 max-w-2xl scroll-mt-6 ${firstRun ? "rounded-2xl border-primary/30 sm:p-7" : ""}`} aria-labelledby="create-draft-heading">
      <h2 id="create-draft-heading" className={`${firstRun ? "text-2xl" : "text-xl"} font-semibold`}>{firstRun ? "Create your first listing" : "Create a draft"}</h2>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">{firstRun ? "Start with a title. Add the details and images as you go." : "Save a title to start your next listing."}</p>
      {isPersonal ? <CreateListingForm key={access.id} submitLabel={firstRun ? "Create my first draft" : undefined} focusOnSuccessId="your-listings" /> : <WorkspaceDraftForm key={access.id} workspaceId={access.id} workspaceName={access.name} submitLabel={firstRun ? "Create my first draft" : undefined} focusOnSuccessId="your-listings" />}
      {firstRun && permissions.canManageShop && <div className="mt-5 border-t pt-5"><Button asChild variant="secondary" className="min-h-11 gap-2 px-4"><Link href={`${workspacePath}/shops/setup`} prefetch={false}><Store className="size-4" aria-hidden="true" />Set up my shop</Link></Button></div>}
    </section>}

    {!firstRun && !permissions.canCreateDraft && home.recentDrafts.length === 0 && <p key="read-only" className="mt-7 text-sm text-muted-foreground">Drafts shared with you will appear here. <Link href={`${workspacePath}/listings`} prefetch={false} className={textLink}>View listings</Link></p>}

    {!firstRun && permissions.canViewWork && (home.milestone || milestoneOptions) && <section key="milestone" className={`${card} mt-7`} aria-labelledby="milestone-heading">
      <h2 id="milestone-heading" className="flex items-center gap-2 text-xl font-semibold"><Flag className="size-5 shrink-0 text-primary" aria-hidden="true" />Launch milestone</h2>
      {home.milestone && <div className="mt-3"><Link href={home.milestone.href} prefetch={false} className={textLink}>{home.milestone.title}</Link><p className="text-sm text-muted-foreground">{TASK_STATUS_LABELS[home.milestone.status as TaskStatus] ?? home.milestone.status}</p></div>}
      {milestoneOptions && <details className="mt-3"><summary className="cursor-pointer py-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-4">{home.milestone ? "Change launch milestone" : "Set launch milestone"}</summary>
        {milestoneOptions.tasks.length ? <MilestoneForm key={`${access.id}:${milestoneOptions.currentTaskId ?? "none"}`} workspaceId={access.id} tasks={milestoneOptions.tasks} currentTaskId={milestoneOptions.currentTaskId} /> : <p className="mt-3 text-sm text-muted-foreground">Create a task in <Link href={`${workspacePath}/work`} className="text-primary underline underline-offset-4">My work</Link>, then choose it here.</p>}
      </details>}
    </section>}

    {!firstRun && permissions.canManageShop && <section key="shops" className={`${card} mt-7`} aria-labelledby="shops-heading">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="shops-heading" className="text-xl font-semibold">Your local shops</h2><Link href={`${workspacePath}/shops/setup`} prefetch={false} className={textLink}>{home.shops.length ? "Add a local shop" : "Set up my shop"}</Link></div>
      {home.shops.length > 0 && <ul className="mt-3 divide-y">{home.shops.map((shop) => <li key={shop.id} className="py-3 font-medium [overflow-wrap:anywhere]"><Link href={`${workspacePath}/shops/${shop.id}/setup`} prefetch={false} className={textLink}>{shop.name} — open shop setup</Link></li>)}</ul>}
      {counts.shops !== undefined && counts.shops > home.shops.length && <Link href={`${workspacePath}/shops`} prefetch={false} className={textLink}>View all shops</Link>}
    </section>}

    {!firstRun && summaries.length > 0 && <section key="summary" className="mt-7" aria-labelledby="summary-heading"><h2 id="summary-heading" className="text-lg font-semibold">Workspace summary</h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{summaries.map(({ label, count }) => <div key={label} className="min-w-0 rounded-xl border bg-card p-4 text-card-foreground"><dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{label}</dt><dd className="mt-2 text-3xl font-semibold tabular-nums">{count}</dd></div>)}</dl>
    </section>}
  </main>;
}
