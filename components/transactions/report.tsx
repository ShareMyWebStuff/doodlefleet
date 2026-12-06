import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { TRANSACTION_CATEGORY_LABELS, transactionSourceLabel } from "@/lib/transactions/source-policy";
import { TRANSACTION_REPORT_GROUP_LABELS as GROUP_LABELS, formatSignedAmount, type TransactionReport } from "@/lib/transactions/report-policy";
import { SERVICE_INVOICE_CATEGORY_LABELS } from "@/lib/service-invoices/ledger-policy";

const categoryLabels: Record<string, string> = { ...TRANSACTION_CATEGORY_LABELS, ...SERVICE_INVOICE_CATEGORY_LABELS };

function query(values: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== "" && value !== undefined && !(key === "page" && value === 1)) params.set(key, String(value));
  }
  return `?${params.toString()}`;
}

function Money({ amount, currency, divisor }: { amount: number | null; currency: string; divisor: number }) {
  return <>{currency} {amount === null ? "Not supplied" : formatSignedAmount(amount, divisor)}</>;
}

export function TransactionReportView({ data }: { data: TransactionReport }) {
  const ledger = `/workspaces/${data.access.id}/transactions`;
  const base = `${ledger}/report`;
  const { filters, range } = data;
  const selectedShop = data.shops.find((shop) => shop.id === filters.shopId);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <Link href={ledger + query({ shopId: filters.shopId })} prefetch={false} className={artworkLink}>Back to transactions and reconciliation</Link>
    <h1 className="mt-5 text-3xl font-semibold">Reconcile and export a period</h1>
    <p className="mt-3 font-medium">Active workspace: {data.access.name}</p>
    <p className="mt-2">{selectedShop?.name ?? "All authorised shops"}</p>
    <p className="mt-3 text-sm">Transaction dates from <strong>{range.startDate}</strong> through <strong>{range.endDate}</strong>, inclusive. Reporting time zone: <strong>{range.timeZone}</strong>.</p>
    {filters.cutoff && <p className="mt-2 text-sm">Source cut-off: <strong>{new Date(filters.cutoff).toISOString()}</strong>. Entries and allocation decisions recorded after this UTC instant are excluded.</p>}
    <p className="mt-2 text-sm text-muted-foreground">A later refund or charge belongs to the period when it occurred. Import dates do not move it into another period.</p>

    <form action={base} method="GET" className={artworkCard + " mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
      {filters.cutoff && <input type="hidden" name="cutoff" value={filters.cutoff} />}
      <SupplierField label="From date (inclusive)"><input type="date" name="startDate" required defaultValue={filters.startDate} className={supplierField} /></SupplierField>
      <SupplierField label="To date (inclusive)"><input type="date" name="endDate" required defaultValue={filters.endDate} className={supplierField} /></SupplierField>
      <SupplierField label="Shop"><select name="shopId" defaultValue={filters.shopId} className={supplierField}><option value="">All authorised shops</option>{data.shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></SupplierField>
      <SupplierField label="Currency"><input name="currency" maxLength={3} defaultValue={filters.currency} placeholder="All currencies" className={supplierField} /></SupplierField>
      <SupplierField label="Reporting category"><select name="group" defaultValue={filters.group} className={supplierField}><option value="">All reporting categories</option>{Object.entries(GROUP_LABELS).map(([group, label]) => <option key={group} value={group}>{label}</option>)}</select></SupplierField>
      <SupplierField label="Entry type"><select name="category" defaultValue={filters.category} className={supplierField}><option value="">All entry types</option>{Object.entries(categoryLabels).map(([category, label]) => <option key={category} value={category}>{label}</option>)}</select></SupplierField>
      <SupplierField label="Evidence and exceptions"><select name="view" defaultValue={filters.view} className={supplierField}><option value="all">All entries</option><option value="exceptions">Needs reconciliation</option><option value="unallocated">Unallocated</option><option value="estimates">Estimates</option></select></SupplierField>
      {filters.orderId && <><input type="hidden" name="orderId" value={filters.orderId} /><p className="self-center text-sm [overflow-wrap:anywhere]">Filtered to order {filters.orderId}. Clear filters to include every order.</p></>}
      <div className="flex flex-wrap items-end gap-4"><button className={supplierButton} type="submit">Apply report filters</button><Link href={base} prefetch={false} className={artworkLink}>Current month</Link></div>
    </form>

    <div className="mt-5 flex flex-wrap items-center gap-4">
      <a href={`/api/workspaces/${data.access.id}/transactions/export` + query({ ...filters, page: 1 })} className={artworkLink}>Download full filtered CSV</a>
      <p className="text-sm">All {data.totalRows} matching rows, including rows on other pages.</p>
    </div>

    {data.sourceIssues.length > 0 && <section className={artworkCard + " mt-6"} aria-labelledby="report-source-exceptions">
      <h2 id="report-source-exceptions" className="text-xl font-semibold">Saved-source exceptions</h2>
      <p className="mt-3 text-sm">{data.sourceIssuesScope}</p>
      <ul className="mt-4 space-y-4 text-sm">{data.sourceIssues.map((issue, index) => <li key={`${issue.code}:${issue.reference}:${index}`} className="rounded border p-3">
        <p className="font-semibold">{issue.code.replaceAll("_", " ")}</p>
        <p className="mt-2 [overflow-wrap:anywhere]">{issue.message}</p>
        <p className="mt-2 [overflow-wrap:anywhere]">Reference: {issue.reference}</p>
        {issue.href && (data.access.role === "owner" || issue.href.includes("/transactions")) && <Link href={issue.href} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Open source exception</Link>}
      </li>)}</ul>
    </section>}

    <section className="mt-7" aria-labelledby="period-totals">
      <h2 id="period-totals" className="text-2xl font-semibold">Confirmed period totals</h2>
      <p className="mt-3 text-sm">Merchant trading, payout movements, service charges and credits, and service invoice payments are separate. Payments settle an invoice; they are not a second service charge. Workspace service invoices appear in the all-shops view for their named merchant. Each currency has its own total. Estimates, unallocated merchant charges and pass-through tax are excluded from confirmed totals.</p>
      {!data.totals.length && <p role="status" className={artworkCard + " mt-4"}>No financial entries match this period and these filters.</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{data.totals.map((total) => <section key={`${total.group}:${total.currency}:${total.divisor}`} className={artworkCard + " min-w-0"}>
        <h3 className="text-lg font-semibold">{GROUP_LABELS[total.group]} · {total.currency}</h3>
        <p className="mt-3 text-2xl font-semibold"><Money amount={total.confirmedMinor} currency={total.currency} divisor={total.divisor} /></p>
        <p className="mt-2 text-sm">{total.confirmedCount} confirmed contributing {total.confirmedCount === 1 ? "row" : "rows"}.</p>
        {total.estimateMinor !== null && <p className="mt-3 text-sm">Estimates (excluded): <Money amount={total.estimateMinor} currency={total.currency} divisor={total.divisor} /></p>}
        {total.exceptionCount > 0 && <p className="mt-3 text-sm">{total.exceptionCount} {total.exceptionCount === 1 ? "entry needs" : "entries need"} reconciliation, including any missing estimates. Actual amounts excluded: <Money amount={total.excludedActualMinor} currency={total.currency} divisor={total.divisor} />.</p>}
        {total.taxMinor !== 0 && <p className="mt-3 text-sm">Pass-through tax (excluded): <Money amount={total.taxMinor} currency={total.currency} divisor={total.divisor} /></p>}
        <Link href={base + query({ ...filters, group: total.group, currency: total.currency, page: 1 }) + "#report-entries"} prefetch={false} className={artworkLink + " mt-4 inline-block"}>Trace this total to its entries</Link>
      </section>)}</div>
    </section>

    <section id="report-entries" className="mt-7 scroll-mt-6" aria-labelledby="period-entries">
      <h2 id="period-entries" className="text-2xl font-semibold">Contributing entries and exceptions</h2>
      <p className="mt-3 text-sm">{data.totalRows} matching rows. Each row links to its retained source and allocation history. A combined charge is represented by its current components once.</p>
      {!data.rows.length && <p role="status" className={artworkCard + " mt-4"}>{data.totalRows ? "This page has no rows. Return to the first page or change the filters." : "No entries match this reporting period and these filters. Record or reconcile entries from Transactions and reconciliation."}</p>}
      <div className="mt-4 space-y-4">{data.rows.map((row) => <article key={row.id} className={artworkCard + " min-w-0"}>
        <div className="flex flex-wrap items-start justify-between gap-3"><h3 className="font-semibold">{categoryLabels[row.category] ?? row.category}</h3><p className="font-semibold"><Money amount={row.signedAmountMinor} currency={row.currency} divisor={row.divisor} /></p></div>
        <p className="mt-2 text-sm">{GROUP_LABELS[row.group]} · {row.shopName}</p>
        <p className="mt-2 text-sm">Transaction date: <time dateTime={row.transactionDate}>{row.reportDate}</time> ({range.timeZone})</p>
        <p className="mt-2 text-sm font-semibold">{row.status === "estimate" ? "Estimate only - excluded" : row.includedInConfirmedTotal ? "Confirmed - included in this category total" : "Confirmed amount - excluded from total"}</p>
        {row.exclusionReason && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{row.exclusionReason}</p>}
        <p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{row.description}</p>
        <p className="mt-2 text-sm [overflow-wrap:anywhere]">Source: {transactionSourceLabel(row.source)} · Reference: {row.reference}</p>
        {row.exceptionReference && <p className="mt-2 text-sm [overflow-wrap:anywhere]">Exception: {row.exceptionReference}</p>}
        <div className="mt-4 flex flex-wrap gap-4"><Link href={row.entryHref} prefetch={false} className={artworkLink}>{row.exceptionReference ? "Open exception and reconcile" : "Open retained entry"}</Link>{row.orderHref && <Link href={row.orderHref} prefetch={false} className={artworkLink}>Order {row.orderReference ?? row.orderId}{row.sku ? ` · ${row.sku}` : ""}</Link>}</div>
      </article>)}</div>
      <nav aria-label="Report pages" className="mt-5 flex flex-wrap items-center gap-5">
        {filters.page > 1 && <Link href={base + query({ ...filters, page: filters.page - 1 })} prefetch={false} className={artworkLink}>Previous page</Link>}
        <p className="text-sm">Page {filters.page}</p>
        {filters.page * data.pageSize < data.totalRows && <Link href={base + query({ ...filters, page: filters.page + 1 })} prefetch={false} className={artworkLink}>Next page</Link>}
      </nav>
    </section>
  </main>;
}
