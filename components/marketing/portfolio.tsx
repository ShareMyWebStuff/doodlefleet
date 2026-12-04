import "server-only";
import { cache } from "react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { serviceAreas } from "@/lib/marketing-content";
import type { PortfolioService } from "@/lib/portfolio/policy";
import type { PublicPortfolioExample } from "@/lib/portfolio/workflow-policy";

// React cache deduplicates this request only. Consent is never cached across
// visitors, and the display-image route independently checks each publication.
const publishedExamples = cache(async (): Promise<PublicPortfolioExample[]> => {
  await connection();
  try { return await getPortfolioService().listPublished(); }
  catch { return []; } // An unavailable review source cannot establish availability.
});
export function PortfolioCards({ examples }: { examples: PublicPortfolioExample[] }) {
  return <div className="mt-5 space-y-6">{examples.map((example) => <figure key={example.publicId} className="overflow-hidden rounded-xl border bg-background"><Image src={example.imageUrl} width={example.width} height={example.height} unoptimized alt={example.altText} className="h-auto w-full object-contain" /><figcaption className="space-y-3 p-4"><h4 className="text-lg font-semibold [overflow-wrap:anywhere]">{example.publicTitle}</h4><p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{example.caption}</p><p className="text-sm font-medium [overflow-wrap:anywhere]">{example.availabilityCopy}</p><Link href="/#enquiry" className="inline-flex min-h-11 scroll-m-6 items-center text-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">Tell us about your shop</Link></figcaption></figure>)}</div>;
}
export async function ServicePortfolio({ service }: { service: PortfolioService }) {
  const examples = (await publishedExamples()).filter((example) => example.service === service);
  return <section className="mt-6 border-t pt-5" aria-label="Reviewed portfolio examples"><h4 className="text-base font-semibold">Reviewed examples</h4>{examples.length ? <PortfolioCards examples={examples} /> : <p className="mt-3 text-sm leading-6 text-muted-foreground">No approved example is published here yet. <Link href="/#enquiry" className="text-primary underline underline-offset-4">Tell us about your shop</Link> to discuss the work and channel support.</p>}</section>;
}
export async function ChannelPortfolioEvidence({ channel }: { channel: string }) {
  const examples = (await publishedExamples()).filter((example) => example.channel === channel);
  return <div className="mt-4 rounded-lg border p-4"><p className="text-sm font-semibold">Evidence for this channel</p>{examples.length ? <ul className="mt-3 space-y-3 text-sm leading-6">{examples.map((example) => <li key={example.publicId}><Link href={`/#${example.service}`} className="font-semibold text-primary underline underline-offset-4">{serviceAreas.find((service) => service.id === example.service)?.title ?? example.service}</Link><p className="mt-1">{example.availabilityCopy}</p></li>)}</ul> : <p className="mt-2 text-sm leading-6 text-muted-foreground">No confirmed live service evidence is published for this channel. Confirm the specific service and channel in your plan.</p>}<p className="mt-3 text-xs leading-5 text-muted-foreground">Evidence for one service or channel does not establish live availability for another.</p></div>;
}

export async function ChannelPortfolioStatus({ channel }: { channel: string }) {
  const examples = (await publishedExamples()).filter((example) => example.channel === channel);
  const label = examples.some((example) => example.claim === "live") ? "Confirmed pilots for named services" : examples.some((example) => example.claim === "rehearsal") ? "Rehearsal evidence only" : examples.length ? "Illustrative examples only" : "Planned support";
  return <span className="rounded-full bg-muted px-3 py-1 text-sm font-medium text-muted-foreground">{label}</span>;
}
