export function supplierMoney(value: number | null, currency: string) {
  return value === null ? "Not recorded" : new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value / 100);
}
export const supplierMarket = (market: string) => market === "GB" ? "United Kingdom (GB)" : market;
