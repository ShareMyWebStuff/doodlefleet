export const invoiceCard = "min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6";
export const invoiceLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4 [overflow-wrap:anywhere]";

export function invoiceMoney(amountMinor: number | null, currency: string, divisor = 100) {
  if (amountMinor === null) return "Not agreed";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: Math.log10(divisor), maximumFractionDigits: Math.log10(divisor) }).format(amountMinor / divisor);
}
export function InvoiceTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toISOString().replace("T", " ").slice(0, 19)} UTC</time>;
}
