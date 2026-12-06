import { Suspense } from "react";
import { InvoiceRecordHashFocus } from "@/components/service-invoices/record-focus";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ServiceInvoicePresentation } from "@/components/service-invoices/presentation";
import { invoiceLink } from "@/components/service-invoices/format";
import { ServicePlanError } from "@/lib/service-plans/access";
import { requireServicePlanPage } from "@/lib/service-plans/pages";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

export const metadata = { title: "Service invoice | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ engagementId: string; invoiceId: string }> };
async function Invoice({ params }: Props) {
  const { user } = await requireServicePlanPage();
  const { engagementId, invoiceId } = await params;
  const data = await (async () => { try { return await getServiceInvoiceService().get(user, engagementId, invoiceId); } catch (error) { if (error instanceof ServicePlanError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><InvoiceRecordHashFocus contextId={invoiceId} /><Link href={`/work/service-invoices/${engagementId}`} prefetch={false} className={invoiceLink}>Back to this merchant&apos;s invoices and delivered work</Link><h1 className="mt-4 text-3xl font-semibold">Service invoice</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Merchant: {data.context.merchantName} - Workspace: {data.context.workspaceName}</p>{data.context.role === "merchant" && <p className="mt-3 text-sm text-muted-foreground">Read-only invoice details. Only the named merchant can decide on a proposed extra charge; the coordinator records issue, payments and credits.</p>}<ServiceInvoicePresentation data={data} /></main>;
}
export default function ServiceInvoicePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading invoice...</p>}><Invoice {...props} /></Suspense>; }
