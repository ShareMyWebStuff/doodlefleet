export const artworkCard = "rounded-xl border bg-card p-5 text-card-foreground sm:p-6";
export const artworkLink = "inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4";
export function ArtworkTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(date)}</time>;
}
export const rightsLabels: Record<string, string> = {
  holder: "Creator or rights holder", basis: "Ownership or licence basis", permittedUses: "Permitted uses", exclusivity: "Exclusivity",
  merchantInvolvement: "Merchant creative involvement", aiDisclosure: "AI disclosure", productionDisclosure: "Production disclosure",
  reference: "Supporting reference or related brand asset", referenceUrl: "Supporting reference URL", briefId: "Related brand and range brief",
};
