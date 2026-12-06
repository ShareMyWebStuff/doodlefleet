import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceSummaries } from "@/components/service-invoices/presentation";
import { invoiceCard, invoiceLink } from "@/components/service-invoices/format";
import { ServicePlanError } from "@/lib/service-plans/access";
import { requireServicePlanPage } from "@/lib/service-plans/pages";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

export const metadata = { title: "Service invoices | DoodleFleet", robots: { index: false, follow: false } };
type Search = Record<string, string | string[] | undefined>;
async function ServiceInvoices({ searchParams }: { searchParams: Promise<Search> }) {
  const { user } = await requireServicePlanPage();
  const query = await searchParams;
  const workspaceId = typeof query.workspace === "string" ? query.workspace : undefined;
  if (query.workspace !== undefined && (!workspaceId || workspaceId.length > 200)) notFound();
  const data = await (async () => { try { return await getServiceInvoiceService().list(user, workspaceId ? { workspaceId } : {}); } catch (error) { if (error instanceof ServicePlanError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Service invoices</h1><p className="mt-3 max-w-prose text-muted-foreground">Review delivered work, agreed allowances, service charges and recorded payments for your authorised engagements.</p>{workspaceId && <Link href="/work/service-invoices" prefetch={false} className={invoiceLink + " mt-3"}>All authorised engagements</Link>}
    <section className={invoiceCard + " mt-6"} aria-labelledby="invoice-engagements"><h2 id="invoice-engagements" className="text-xl font-semibold">Merchants and agreements</h2>{!data.engagements.length ? <p className="mt-4 text-sm text-muted-foreground">No service engagements are assigned to you. Access requires an explicit engagement assignment or redeemed merchant ownership.</p> : <ul className="mt-4 divide-y">{data.engagements.map((engagement) => <li key={engagement.id} className="min-w-0 py-4"><Link href={`/work/service-invoices/${engagement.id}`} prefetch={false} className={invoiceLink + " font-semibold"}>{engagement.merchantName}</Link><p className="mt-1 text-sm [overflow-wrap:anywhere]">Workspace: {engagement.workspaceName}</p><p className="mt-2 text-sm text-muted-foreground">{engagement.role === "representative" ? "Assigned service coordinator: prepare invoices and record completed work." : "Merchant: review invoices and decide on proposed extra charges."}</p></li>)}</ul>}</section>
    <section className={invoiceCard + " mt-6"} aria-labelledby="all-invoices"><h2 id="all-invoices" className="text-xl font-semibold">Invoices</h2><InvoiceSummaries invoices={data.invoices} /></section>
  </main>;
}
export default function ServiceInvoiceListPage(props: { searchParams: Promise<Search> }) { return <Suspense fallback={<p role="status" className="p-6">Loading service invoices...</p>}><ServiceInvoices {...props} /></Suspense>; }
