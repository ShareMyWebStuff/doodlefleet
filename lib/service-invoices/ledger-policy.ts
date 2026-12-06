/** Read-only source categories. Recording these directly through marketplace
 * transaction CRUD is deliberately unsupported. The invoice is authoritative. */
export const SERVICE_INVOICE_CATEGORY_LABELS = {
  service_invoice_charge: "Issued DoodleFleet service invoice",
  service_invoice_credit: "DoodleFleet service invoice credit",
  service_invoice_payment: "Recorded service invoice payment",
} as const;
export function isServiceInvoiceCategory(value: string) {
  return Object.hasOwn(SERVICE_INVOICE_CATEGORY_LABELS, value);
}
