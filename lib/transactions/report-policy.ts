import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { TransactionEntryRecord, TransactionFilters } from "./policy";
import { transactionCategorySign } from "./calculations";
import type { TransactionCategory, TransactionSourceIssue } from "./source-policy";

export const TRANSACTION_REPORT_TIME_ZONE = "Europe/London";
export const TRANSACTION_REPORT_GROUPS = ["merchant_trading", "payout_movements", "service_charges", "service_payments"] as const;
export type TransactionReportGroup = typeof TRANSACTION_REPORT_GROUPS[number];
export const TRANSACTION_REPORT_GROUP_LABELS: Record<TransactionReportGroup, string> = {
  merchant_trading: "Merchant trading", payout_movements: "Payout movements", service_charges: "DoodleFleet service charges", service_payments: "Service invoice payments (settlement)",
};
export type TransactionReportFilters = TransactionFilters & { startDate: string; endDate: string; group: TransactionReportGroup | ""; cutoff?: string };
export type TransactionReportRange = { startDate: string; endDate: string; timeZone: string; startAt: string; endAtExclusive: string };
export type TransactionReportRow = {
  id: string; entryId: string; shopId: string; shopName: string; transactionDate: string; reportDate: string;
  group: TransactionReportGroup; category: string; status: string; signedAmountMinor: number | null; currency: string; divisor: number;
  source: string; reference: string; orderId: string | null; orderReference: string | null; lineId: string | null; sku: string | null;
  exceptionReference: string | null; exclusionReason: string | null; includedInConfirmedTotal: boolean;
  entryHref: string; orderHref: string | null; description: string;
};
export type TransactionReportTotal = {
  group: TransactionReportGroup; currency: string; divisor: number; confirmedMinor: number; estimateMinor: number | null;
  excludedActualMinor: number; taxMinor: number; rowCount: number; confirmedCount: number; exceptionCount: number;
};
export type TransactionReport = {
  access: WorkspaceAccess; filters: TransactionReportFilters; range: TransactionReportRange; shops: { id: string; name: string }[];
  totalRows: number; pageSize: number; rows: TransactionReportRow[]; totals: TransactionReportTotal[];
  sourceIssues: TransactionSourceIssue[]; sourceIssuesScope: string;
};
export type TransactionReportOrder = { id: string; reference: string; receiptId: string | null; lines: { id: string; sku: string | null }[] };
export class TransactionReportError extends Error {
  constructor(readonly field: string, message: string) { super(message); this.name = "TransactionReportError"; }
}
const calendar = new Intl.DateTimeFormat("en-GB", { timeZone: TRANSACTION_REPORT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TRANSACTION_REPORT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function parts(formatter: Intl.DateTimeFormat, at: Date) { return Object.fromEntries(formatter.formatToParts(at).map((part) => [part.type, part.value])); }
export function transactionReportDate(at: Date | string) { const value = parts(calendar, new Date(at)); return `${value.year}-${value.month}-${value.day}`; }
function calendarDate(value: unknown, field: string) {
  if (typeof value !== "string" || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u.test(value)) throw new TransactionReportError(field, "Choose a calendar date in YYYY-MM-DD format.");
  const at = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(at.getTime()) || at.toISOString().slice(0, 10) !== value || value === "9999-12-31") throw new TransactionReportError(field, "Choose an existing supported calendar date.");
  return value;
}
function nextDate(value: string) { const at = new Date(`${value}T00:00:00.000Z`); at.setUTCDate(at.getUTCDate() + 1); return at.toISOString().slice(0, 10); }
function midnight(value: string) {
  const wanted = new Date(`${value}T00:00:00.000Z`).getTime(); let candidate = wanted;
  // Resolve London midnight, including the 23/25-hour dates around daylight saving.
  for (let attempt = 0; attempt < 3; attempt++) { const p = parts(clock, new Date(candidate)), civil = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)); const adjusted = candidate + wanted - civil; if (adjusted === candidate) break; candidate = adjusted; }
  return new Date(candidate).toISOString();
}
export function transactionReportRange(start: string, end: string): TransactionReportRange {
  const startDate = calendarDate(start, "startDate"), endDate = calendarDate(end, "endDate");
  if (startDate > endDate) throw new TransactionReportError("endDate", "The reporting end date must be on or after the start date.");
  return { startDate, endDate, timeZone: TRANSACTION_REPORT_TIME_ZONE, startAt: midnight(startDate), endAtExclusive: midnight(nextDate(endDate)) };
}
export function transactionReportCutoff(value: unknown, now = new Date()): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?(?:Z|[+-][0-9]{2}:[0-9]{2})$/u.test(value)) throw new TransactionReportError("cutoff", "Choose an exact source cut-off timestamp with a time zone.");
  const at = new Date(value);
  const day = new Date(value.slice(0, 10) + "T00:00:00.000Z");
  if (!Number.isFinite(at.getTime()) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10) || at > now) throw new TransactionReportError("cutoff", "The source cut-off must be a valid instant no later than the server time.");
  return at.toISOString();
}
export function parseTransactionReportDates(value: Record<string, unknown>, now = new Date()) {
  const today = transactionReportDate(now), first = `${today.slice(0, 7)}-01`, last = new Date(`${first}T00:00:00.000Z`);
  last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  const hasStart = value.startDate !== undefined && value.startDate !== "", hasEnd = value.endDate !== undefined && value.endDate !== "";
  if (hasStart !== hasEnd) throw new TransactionReportError(hasStart ? "endDate" : "startDate", "Choose both the reporting start and end date.");
  const range = transactionReportRange(hasStart ? calendarDate(value.startDate, "startDate") : first, hasEnd ? calendarDate(value.endDate, "endDate") : last.toISOString().slice(0, 10));
  const group = value.group === undefined || value.group === "" ? "" : value.group;
  if (typeof group !== "string" || group !== "" && !(TRANSACTION_REPORT_GROUPS as readonly string[]).includes(group)) throw new TransactionReportError("group", "Choose a supported reporting category.");
  const cutoff = transactionReportCutoff(value.cutoff, now);
  return { startDate: range.startDate, endDate: range.endDate, group: group as TransactionReportFilters["group"], ...(cutoff ? { cutoff } : {}) };
}
export function transactionReportGroup(category: string): TransactionReportGroup {
  return category === "payout_in" || category === "payout_out" ? "payout_movements" : category === "service_invoice_payment" ? "service_payments" : ["peppypress_service_charge", "service_invoice_charge", "service_invoice_credit"].includes(category) ? "service_charges" : "merchant_trading";
}
function signed(category: string, amount: number | null) { return amount === null ? null : amount * (category === "tax" ? 1 : transactionCategorySign(category as TransactionCategory)); }
export function buildTransactionReportRows(entries: TransactionEntryRecord[], orders: TransactionReportOrder[], filters: TransactionReportFilters): TransactionReportRow[] {
  const orderMap = new Map(orders.map((order) => [order.id, order])); const rows: TransactionReportRow[] = [];
  const range = transactionReportRange(filters.startDate, filters.endDate);
  for (const entry of entries) {
    const date = new Date(entry.occurredAt).toISOString();
    if (filters.cutoff && (new Date(entry.createdAt).toISOString() > filters.cutoff || date > filters.cutoff) || date < range.startAt || date >= range.endAtExclusive || filters.shopId && entry.shopId !== filters.shopId || filters.currency && entry.currency !== filters.currency) continue;
    const pieces = entry.parts.length ? entry.parts.map((part) => ({ id: `${entry.id}:${part.id}`, category: part.category, amountMinor: part.amountMinor, orderId: part.orderId, lineId: part.lineId, sku: part.sku, orderReference: part.receiptId })) : [{ id: entry.id, category: entry.category, amountMinor: entry.amountMinor, orderId: entry.boundOrderId, lineId: entry.boundLineId, sku: null, orderReference: null }];
    for (const piece of pieces) {
      const group = transactionReportGroup(piece.category), order = piece.orderId ? orderMap.get(piece.orderId) : undefined;
      const unallocated = group === "merchant_trading" && (entry.unallocated || !piece.orderId || piece.category === "supplier_charge");
      const missing = entry.status === "estimate" && piece.amountMinor === null;
      if (filters.group && group !== filters.group || filters.category && entry.category !== filters.category && piece.category !== filters.category || filters.orderId && piece.orderId !== filters.orderId) continue;
      if (filters.view === "unallocated" && !unallocated || filters.view === "estimates" && entry.status !== "estimate" || filters.view === "exceptions" && !(unallocated || missing || piece.category === "refund")) continue;
      const exclusionReason = entry.status === "estimate" ? "Estimate: excluded from confirmed totals." : unallocated ? entry.matchingIssue ?? "Unmatched actual charge: reconcile its order allocation before including it in confirmed totals." : piece.category === "tax" ? "Tax collected is pass-through and is excluded from merchant-trading contribution." : null;
      const exceptionReference = unallocated || missing ? entry.id : null;
      rows.push({ id: piece.id, entryId: entry.id, shopId: entry.shopId, shopName: entry.shopName, transactionDate: date, reportDate: transactionReportDate(date), group, category: piece.category, status: entry.status, signedAmountMinor: signed(piece.category, piece.amountMinor), currency: entry.currency, divisor: entry.divisor, source: entry.source, reference: entry.reference, orderId: piece.orderId, orderReference: piece.orderReference ?? order?.receiptId ?? order?.reference ?? null, lineId: piece.lineId, sku: piece.sku ?? order?.lines.find((line) => line.id === piece.lineId)?.sku ?? null, exceptionReference, exclusionReason, includedInConfirmedTotal: entry.status === "confirmed" && !unallocated && piece.category !== "tax", entryHref: entry.href, orderHref: piece.orderId ? `${entry.href.split("/transactions/")[0]}/orders/${piece.orderId}/transactions` : null, description: entry.description });
    }
  }
  return rows.sort((left, right) => right.transactionDate.localeCompare(left.transactionDate) || right.id.localeCompare(left.id));
}
function exact(value: bigint) { const result = Number(value); if (!Number.isSafeInteger(result)) throw new TransactionReportError("amountMinor", "The reporting total exceeds the supported exact integer range."); return result; }
export function calculateTransactionReportTotals(rows: TransactionReportRow[]): TransactionReportTotal[] {
  const groups = new Map<string, TransactionReportRow[]>();
  for (const row of rows) { const key = JSON.stringify([row.group, row.currency, row.divisor]); groups.set(key, [...groups.get(key) ?? [], row]); }
  return [...groups.values()].map((values) => {
    const { group, currency, divisor } = values[0], estimates = values.filter((row) => row.status === "estimate");
    const sum = (selected: TransactionReportRow[]) => exact(selected.reduce((total, row) => total + BigInt(row.signedAmountMinor ?? 0), 0n));
    return { group, currency, divisor, confirmedMinor: sum(values.filter((row) => row.includedInConfirmedTotal)), estimateMinor: estimates.some((row) => row.signedAmountMinor === null) ? null : sum(estimates), excludedActualMinor: sum(values.filter((row) => row.status === "confirmed" && !row.includedInConfirmedTotal && row.category !== "tax")), taxMinor: sum(values.filter((row) => row.status === "confirmed" && row.category === "tax")), rowCount: values.length, confirmedCount: values.filter((row) => row.includedInConfirmedTotal).length, exceptionCount: values.filter((row) => row.exceptionReference).length };
  }).sort((left, right) => TRANSACTION_REPORT_GROUPS.indexOf(left.group) - TRANSACTION_REPORT_GROUPS.indexOf(right.group) || left.currency.localeCompare(right.currency) || left.divisor - right.divisor);
}
export function formatSignedAmount(amountMinor: number | null, divisor: number) {
  if (amountMinor === null) return "";
  if (!Number.isSafeInteger(amountMinor) || ![1, 10, 100, 1000, 10000].includes(divisor)) throw new TransactionReportError("amountMinor", "Use exact minor units and a supported currency divisor.");
  const digits = Math.log10(divisor), absolute = BigInt(Math.abs(amountMinor)), whole = absolute / BigInt(divisor), remainder = absolute % BigInt(divisor);
  return `${amountMinor < 0 ? "-" : ""}${whole}${digits ? `.${remainder.toString().padStart(digits, "0")}` : ""}`;
}
function csvText(value: unknown) { let text = value === null || value === undefined ? "" : String(value); if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; }
/** Full filtered rows from the same projection as the screen; estimates and
 * exceptions retain their amounts plus an explicit inclusion flag. */
export function reportCsv(report: Pick<TransactionReport, "rows" | "range">) {
  const header = ["transaction_date", "reporting_date", "reporting_time_zone", "period_start", "period_end", "shop", "shop_id", "category", "entry_type", "signed_amount", "currency", "status", "included_in_confirmed_total", "source", "stable_reference", "order_reference", "order_id", "line_reference", "line_id", "exception_reference", "exception_or_exclusion_reason", "entry_id", "row_id", "description"];
  const lines = report.rows.map((row) => [row.transactionDate, row.reportDate, report.range.timeZone, report.range.startDate, report.range.endDate, row.shopName, row.shopId, TRANSACTION_REPORT_GROUP_LABELS[row.group], row.category.replace(/^peppypress(?=_|$)/u, "doodlefleet"), formatSignedAmount(row.signedAmountMinor, row.divisor), row.currency, row.status, row.includedInConfirmedTotal ? "yes" : "no", row.source.replace(/^peppypress(?=_|$)/u, "doodlefleet"), row.reference, row.orderReference, row.orderId, row.sku, row.lineId, row.exceptionReference, row.exclusionReason, row.entryId, row.id, row.description].map((value, index) => index === 9 ? `"${value}"` : csvText(value)).join(","));
  return `\uFEFF${header.map(csvText).join(",")}\r\n${lines.join("\r\n")}${lines.length ? "\r\n" : ""}`;
}
