import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PLAN_STATUS_LABELS } from "@/components/service-plans/labels";
import { ServicePlanError } from "@/lib/service-plans/access";
import { requireServicePlanPage } from "@/lib/service-plans/pages";
import { getServicePlanService } from "@/lib/service-plans/runtime";

export const metadata = { title: "Service plan | DoodleFleet", robots: { index: false, follow: false } };
type Search = Record<string, string | string[] | undefined>;

async function ServicePlans({ searchParams }: { searchParams: Promise<Search> }) {
  const { user } = await requireServicePlanPage();
  const query = await searchParams;
  const workspaceId = typeof query.workspace === "string" ? query.workspace : undefined;
  if (workspaceId && workspaceId.length > 200) notFound();
  const numericPage = Number(query.page ?? 1);
  const page = Number.isSafeInteger(numericPage) && numericPage > 0 && numericPage <= 1_000_000 ? numericPage : 1;
  const result = await (async () => {
    try { return await getServicePlanService().list(user, { ...(workspaceId ? { workspaceId } : {}), page }); }
    catch (error) {
      if (error instanceof ServicePlanError && [403, 404].includes(error.status)) notFound();
      throw error;
    }
  })();
  const href = (next: number) => "/work/service-plan?" + new URLSearchParams({ ...(workspaceId ? { workspace: workspaceId } : {}), page: String(next) }).toString();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Service plan</h1>
    <p className="mt-3 max-w-prose text-muted-foreground">Prepare, review and reopen the agreed terms for each managed engagement.</p>
    {workspaceId && <Link href="/work/service-plan" prefetch={false} className="mt-3 inline-flex min-h-11 items-center text-primary underline underline-offset-4">All authorised engagements</Link>}
    <p className="mt-5 text-sm text-muted-foreground">{result.total} {result.total === 1 ? "engagement" : "engagements"}</p>
    {result.records.length ? <ul className="mt-3 divide-y rounded-xl border bg-card text-card-foreground">{result.records.map((record) => <li key={record.engagementId} className="grid min-w-0 gap-4 p-5 md:grid-cols-3">
      <div className="min-w-0"><Link prefetch={false} href={"/work/service-plan/" + record.engagementId} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 [overflow-wrap:anywhere]">{record.merchantName}</Link><p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{record.workspaceName ?? "Awaiting merchant workspace"}</p><p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">Engagement {record.engagementId}</p></div>
      <div className="min-w-0 text-sm [overflow-wrap:anywhere]"><p className="font-medium">{PLAN_STATUS_LABELS[record.status] ?? record.status}</p><p className="mt-2">Current agreement: {record.currentAcceptedVersion ? "version " + record.currentAcceptedVersion : "No agreed version"}</p><p className="mt-2 text-muted-foreground">Representative: {record.representative?.name ?? "Not assigned"}</p></div>
      <p className="text-sm [overflow-wrap:anywhere]">{record.nextActor ? <>Next: <strong>{record.nextActor.name}</strong> ({record.nextActor.role === "merchant" ? "merchant decision-maker" : "service representative"})</> : record.status === "accepted" ? "No action needed." : "Awaiting a representative assignment."}</p>
    </li>)}</ul> : <div className="mt-4 rounded-xl border p-6"><p className="text-muted-foreground">{workspaceId ? "No authorised managed engagements in this workspace." : "No service plans are assigned to you yet."}</p>{user.role === "seller" && <p className="mt-3">You can continue creating drafts in your personal workspace. <Link href="/dashboard#create-draft" className="text-primary underline underline-offset-4">Create a draft</Link>.</p>}</div>}
    <nav aria-label="Service plan pages" className="mt-5 flex flex-wrap items-center gap-5">{result.page > 1 && <Link prefetch={false} href={href(result.page - 1)} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Previous page</Link>}<span className="text-sm text-muted-foreground">Page {result.page}</span>{result.page * result.pageSize < result.total && <Link prefetch={false} href={href(result.page + 1)} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Next page</Link>}</nav>
  </main>;
}

export default function ServicePlanListPage(props: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading service plans…</p>}><ServicePlans {...props} /></Suspense>;
}
