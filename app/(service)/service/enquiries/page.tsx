import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ENQUIRY_STATUS_LABELS } from "@/components/service-desk/status";
import { requireIntakePage } from "@/lib/service-desk/pages";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export const metadata = { title: "Enquiries | DoodleFleet", robots: { index: false, follow: false } };
type Search = Record<string, string | string[] | undefined>;

async function Enquiries({ searchParams }: { searchParams: Promise<Search> }) {
  const { user } = await requireIntakePage();
  const query = await searchParams;
  const status = typeof query.status === "string" && Object.hasOwn(ENQUIRY_STATUS_LABELS, query.status) ? query.status : "";
  const pageValue = Number(query.page ?? 1);
  const page = Number.isSafeInteger(pageValue) && pageValue > 0 && pageValue < 100_000 ? pageValue : 1;
  const result = await getServiceDeskService().list(user, { ...(status ? { status } : {}), page });
  const pageHref = (target: number) => "/service/enquiries?" + new URLSearchParams({ ...(status ? { status } : {}), page: String(target) }).toString();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Service desk</p><h1 className="mt-2 text-3xl font-semibold">Enquiries</h1>
    <p className="mt-3 max-w-prose text-muted-foreground">Assign enquiries, record qualification and proposals, and invite the named merchant after they explicitly accept.</p>
    <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
      <label className="text-sm font-medium">Status<select name="status" defaultValue={status} className="mt-2 block min-h-11 rounded-lg border border-input bg-background px-3 py-2">
        <option value="">All statuses</option>{Object.entries(ENQUIRY_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label><Button type="submit" variant="outline" className="min-h-11">Filter enquiries</Button>
    </form>
    <p className="mt-6 text-sm text-muted-foreground">{result.total} {result.total === 1 ? "enquiry" : "enquiries"}{status ? " · " + ENQUIRY_STATUS_LABELS[status] : ""}</p>
    {result.records.length ? <ul className="mt-3 divide-y rounded-xl border bg-card text-card-foreground">
      {result.records.map((enquiry) => <li key={enquiry.id} className="grid min-w-0 gap-3 p-5 md:grid-cols-4">
        <div className="min-w-0 md:col-span-2"><Link href={"/service/enquiries/" + enquiry.id} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 [overflow-wrap:anywhere]">{enquiry.name}</Link><p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{enquiry.email}</p></div>
        <div><p className="text-sm font-medium">{ENQUIRY_STATUS_LABELS[enquiry.status] ?? enquiry.status}</p><p className="mt-2 text-sm text-muted-foreground">Assigned to {enquiry.assignee?.name ?? "Unassigned"}</p></div>
        <p className="text-sm text-muted-foreground">Received <time className="block" dateTime={enquiry.createdAt.toISOString()}>{enquiry.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC</time></p>
      </li>)}
    </ul> : <p className="mt-4 rounded-xl border p-6 text-muted-foreground">{status || page > 1 ? "No enquiries match this view. Choose All statuses or return to the first page." : "No enquiries yet. Submissions from Tell us about your shop will appear here."}</p>}
    <nav aria-label="Enquiry pages" className="mt-5 flex flex-wrap items-center gap-5">{page > 1 && <Link href={pageHref(page - 1)} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4" prefetch={false}>Previous page</Link>}<span className="text-sm text-muted-foreground">Page {result.page}</span>{page * result.pageSize < result.total && <Link href={pageHref(page + 1)} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4" prefetch={false}>Next page</Link>}</nav>
  </main>;
}

export default function EnquiriesPage(props: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading enquiries…</p>}><Enquiries {...props} /></Suspense>;
}
