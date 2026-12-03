import { randomUUID } from "node:crypto";
import { readyTransactionSources, transactionFixtureDates, type TransactionFixtureDates } from "./transaction-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** The original PP031 snapshot has exactly GBP40 paid. No receipt field is
 * rewritten after ingestion to manufacture a reporting result. */
export function readyTransactionPeriodSources(context: SceneFixtureContext, shopId: string, dates: TransactionFixtureDates = transactionFixtureDates) {
  return readyTransactionSources(context, shopId, dates, (raw) => {
    raw.subtotal.amount = "4000";
    raw.discount_amt.amount = "0";
    raw.total_shipping_cost.amount = "0";
    raw.grandtotal.amount = "4000";
    for (const line of raw.transactions) line.shipping_cost.amount = "0";
  });
}

export function transactionPeriodActual(shopId: string, orderId: string | null, reference: string, category: string, amountMinor: number, extra: Record<string, unknown> = {}) {
  return {
    shopId, source: category === "marketplace_fee" || category.startsWith("payout_") ? "marketplace_statement" : category === "peppypress_service_charge" ? "merchant_record" : "supplier_statement",
    reference, category, status: "confirmed", amountMinor, currency: "GBP",
    occurredAt: transactionFixtureDates.charges,
    ...(orderId ? { orderId } : {}),
    description: "Illustrative period-report fixture evidence, never a provider write.",
    evidence: "The merchant checked this exact local source reference and transaction date. No money moved.",
    confirmed: true, requestKey: randomUUID(), ...extra,
  };
}

/** Independent RFC4180 reader, including embedded commas, quotes and CR/LF. */
export function transactionCsvRows(csv: string): Record<string, string>[] {
  const records: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const text = csv.replace(/^\uFEFF/u, "");
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) { row.push(field); field = ""; }
    else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index++;
      row.push(field); records.push(row); row = []; field = "";
    } else field += character;
  }
  if (quoted) throw new Error("Unclosed CSV quoted field.");
  if (field || row.length) { row.push(field); records.push(row); }
  const headers = records.shift() ?? [];
  return records.filter((record) => record.some(Boolean)).map((record) => {
    if (record.length !== headers.length) throw new Error("CSV row width differs from its header.");
    return Object.fromEntries(headers.map((header, index) => [header, record[index]]));
  });
}
