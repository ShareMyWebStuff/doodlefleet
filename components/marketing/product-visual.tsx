import Image from "next/image";
import { Check, PackageCheck } from "lucide-react";

import { cn } from "@/lib/utils";

const artwork = "/images/sunday-stems.svg";

function ArtPrint({
  className,
  framed = false,
  alt = "",
  preload = false,
}: {
  className?: string;
  framed?: boolean;
  alt?: string;
  preload?: boolean;
}) {
  return (
    <div className={cn(framed && "rounded-sm border border-[#a77c53] bg-[#c09a73] p-2 shadow-[0_12px_24px_-12px_#14263d55] sm:p-2.5", className)}>
      <div className={cn(framed && "border border-[#94704f] bg-[#f3e9d9] p-1.5")}>
        <Image src={artwork} width={600} height={780} alt={alt} unoptimized preload={preload} className="block h-auto w-full" />
      </div>
    </div>
  );
}

export function HeroVisual() {
  return (
    <figure className="relative mx-auto h-[440px] w-full max-w-[590px] overflow-hidden rounded-[2rem] border border-[#ccd7dc] bg-[#e6f0ef] sm:h-[520px] lg:h-[540px]">
      <figcaption className="absolute top-5 left-5 rounded-full bg-[#faf9f6] px-3 py-1.5 text-sm font-medium text-[#14263d]">
        Illustrative example
      </figcaption>

      <div className="absolute top-[18%] left-[6%] w-[56%] max-w-[272px] -rotate-[7deg]">
        <ArtPrint framed preload alt="Sunday Stems botanical art print in a natural wood frame, with tangerine flowers and teal leaves." />
      </div>

      <div className="absolute top-[25%] right-[5%] w-[45%] max-w-[232px] rotate-[3deg] rounded-xl border border-[#ccd7dc] bg-[#faf9f6] p-3 text-[#14263d] shadow-[0_12px_28px_-18px_#14263d66] sm:p-4">
        <p className="text-sm font-medium text-[#526477]">Listing notes</p>
        <p className="mt-2 text-base leading-snug font-semibold">Sunday Stems</p>
        <div className="my-3 h-px bg-[#ccd7dc]" />
        <ul className="space-y-2 text-sm leading-snug text-[#526477]">
          <li className="flex items-start gap-1.5"><Check className="mt-0.5 size-3.5 shrink-0 text-[#007e80]" aria-hidden="true" />A4 / A3</li>
          <li className="flex items-start gap-1.5"><Check className="mt-0.5 size-3.5 shrink-0 text-[#007e80]" aria-hidden="true" />Frame options</li>
        </ul>
      </div>

      <div className="absolute right-[8%] bottom-[9%] flex w-[72%] max-w-[340px] rotate-[3deg] items-center gap-3 rounded-lg border border-[#b58f68] bg-[#d9b895] p-3 text-[#14263d] shadow-[0_14px_24px_-18px_#14263d66] sm:gap-4 sm:p-4">
        <div className="w-12 shrink-0 border border-[#e0cfba] bg-[#fcf6e9] p-1 sm:w-14"><ArtPrint /></div>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Prepared order</p>
          <p className="mt-1 text-sm leading-relaxed">Sunday Stems · A4</p>
        </div>
      </div>
    </figure>
  );
}

function JourneySteps({ steps, start }: { steps: { title: string; description: string }[]; start: number }) {
  return (
    <ol start={start} className="mt-5 list-decimal space-y-4 pl-5 marker:text-primary marker:font-semibold">
      {steps.map((step) => (
        <li key={step.title} className="pl-1">
          <h4 className="text-base font-semibold">{step.title}</h4>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
        </li>
      ))}
    </ol>
  );
}

export function ProductJourney() {
  return (
    <div>
      <p className="mb-5 inline-flex rounded-full bg-secondary px-3 py-1.5 text-sm font-medium text-secondary-foreground">Illustrative service workflow</p>
      <div className="grid gap-6 lg:grid-cols-3">
        <article className="min-w-0 rounded-2xl border bg-card p-5 text-card-foreground sm:p-6">
          <div className="flex h-[260px] items-center justify-center gap-5 overflow-hidden rounded-xl bg-muted p-5">
            <ArtPrint className="w-[42%] max-w-[112px] shrink-0 -rotate-[8deg] shadow-sm" alt="The original Sunday Stems artwork, prepared as an unframed print." />
            <ArtPrint framed className="w-[44%] max-w-[118px] shrink-0 rotate-[7deg]" />
          </div>
          <h3 className="mt-6 text-xl font-semibold">Create the product</h3>
          <JourneySteps start={1} steps={[
            { title: "Original artwork", description: "Begin with an approved botanical design that can carry through the whole range." },
            { title: "Sizes & finishes", description: "A4 or A3, unframed or in a natural wood frame. Agree the options before preparing the assets." },
          ]} />
        </article>

        <article className="min-w-0 rounded-2xl border bg-card p-5 text-card-foreground sm:p-6">
          <div className="flex h-[260px] items-center justify-center overflow-hidden rounded-xl bg-muted p-5">
            <div className="w-full max-w-[270px] rounded-lg border bg-background p-4">
              <div className="flex items-center gap-4">
                <ArtPrint className="w-16 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm leading-snug font-semibold">Sunday Stems botanical art print</p>
                  <p className="mt-2 text-sm text-muted-foreground">A4 / A3</p>
                </div>
              </div>
              <div className="mt-4 border-t pt-3 text-sm leading-relaxed text-muted-foreground">Artwork, options and delivery details prepared for the chosen shop.</div>
            </div>
          </div>
          <h3 className="mt-6 text-xl font-semibold">Prepare it for the shop</h3>
          <JourneySteps start={3} steps={[
            { title: "Mockups & listing", description: "Product images, a clear title and the details buyers need to choose their print." },
            { title: "Prepared for a channel", description: "Review the category, product options and delivery information for the selected sales channel." },
          ]} />
        </article>

        <article className="min-w-0 rounded-2xl border bg-card p-5 text-card-foreground sm:p-6">
          <div className="relative h-[260px] overflow-hidden rounded-xl bg-muted p-5">
            <p className="absolute top-5 left-5 max-w-[100px] text-sm font-medium text-muted-foreground">Matching promotion</p>
            <div className="absolute top-5 right-6 w-[112px] rotate-[10deg] rounded-md border bg-background p-2 shadow-sm">
              <ArtPrint />
            </div>
            <div className="absolute bottom-6 left-5 w-[79%] -rotate-[5deg] rounded-lg border border-[#b58f68] bg-[#d9b895] p-4 text-[#14263d] shadow-sm">
              <div className="flex items-center gap-3"><PackageCheck className="size-6 shrink-0" aria-hidden="true" /><p className="text-sm font-semibold">Order notes</p></div>
              <p className="mt-3 text-sm">A4 · natural frame</p>
              <p className="mt-1 text-sm">Options checked for fulfilment</p>
            </div>
          </div>
          <h3 className="mt-6 text-xl font-semibold">Keep the details connected</h3>
          <JourneySteps start={5} steps={[
            { title: "Order checks", description: "Confirm the chosen size, frame and delivery details before the agreed production and fulfilment steps." },
            { title: "Matching promotion", description: "Use the same approved artwork in a coordinated asset for your promotional content." },
          ]} />
        </article>
      </div>
    </div>
  );
}
