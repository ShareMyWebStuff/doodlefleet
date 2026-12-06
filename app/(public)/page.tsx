import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Check, Plus } from "lucide-react";
import "@/components/marketing/marketing.css";

import { ServicePortfolio, ChannelPortfolioEvidence, ChannelPortfolioStatus } from "@/components/marketing/portfolio";
import { EnquiryForm } from "@/components/marketing/enquiry-form";
import { HeroVisual, ProductJourney } from "@/components/marketing/product-visual";
import { Button } from "@/components/ui/button";
import { enquiriesConfigured } from "@/lib/enquiries/config";
import {
  faqs, ownershipPrinciples, processSteps, promotions, promotionScopeNote,
  salesChannels, serviceAreas, supportOptions, workspaceSummary,
} from "@/lib/marketing-content";
import { publicNavigation } from "@/lib/public-navigation";

export const metadata: Metadata = {
  title: "DoodleFleet | Create products. Launch your shop. Grow your business.",
  description: "Product design, shop setup, listings, promotion and practical support for selling online. Tell DoodleFleet about your idea or existing shop.",
  openGraph: {
    title: "Your products. Your brand. Your business. | DoodleFleet",
    description: "Creative work, a practical workspace and agreed support to help you create, launch, manage and grow your shop.",
    type: "website",
    locale: "en_GB",
    siteName: "DoodleFleet",
  },
  twitter: { card: "summary_large_image" },
};

const container = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";
const sectionHeading = "text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-[2.75rem]";
const eyebrow = "text-sm font-semibold tracking-wide text-primary";

function EnquiryLink({ children = publicNavigation.primary.label }: { children?: ReactNode }) {
  return (
    <Button asChild className="h-auto min-h-12 max-w-full px-5 py-3 text-base whitespace-normal text-center">
      <Link href={publicNavigation.primary.href!}>{children}</Link>
    </Button>
  );
}

async function AvailableEnquiryForm() {
  // Read deployment configuration at request time, outside the cached page shell.
  await connection();
  return <EnquiryForm available={enquiriesConfigured()} />;
}

export default function Home() {
  return (
    <main id="main-content" tabIndex={-1} className="marketing-page flex-1 outline-none">
      <section aria-labelledby="hero-heading" className="border-b">
        <div className={`${container} grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1.08fr_1fr] lg:gap-10 lg:py-20`}>
          <div className="min-w-0">
            <p className="inline-flex rounded-full bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground">
              Your products. Your brand. Your business.
            </p>
            <h1 id="hero-heading" className="mt-6 text-[2.55rem] leading-[1.08] font-semibold tracking-[-0.045em] sm:text-6xl lg:text-[3.55rem] xl:text-[3.85rem]">
              Create your products.<br />
              Launch your shop.<br />
              <span className="text-primary">Grow your business.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
              Get help with product design, shop setup, search-friendly listings, promotion and the day-to-day work of selling online — all through one connected service.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <EnquiryLink />
              <Button asChild variant="outline" className="h-12 px-5 text-base">
                <Link href="/#how-it-works">See how it works</Link>
              </Button>
            </div>
            <p className="mt-5 max-w-md text-sm leading-6 text-muted-foreground">
              Starting with an idea or improving an existing shop? Let’s plan your next step.
            </p>
          </div>
          <HeroVisual />
        </div>
      </section>

      <section id="our-approach" aria-labelledby="approach-heading" className="py-16 sm:py-20">
        <div className={container}>
          <div className="grid gap-6 lg:grid-cols-2 lg:gap-16">
            <h2 id="approach-heading" className={sectionHeading}>There’s a lot behind a successful shop. We help bring it together.</h2>
            <p className="max-w-xl self-end text-lg leading-relaxed text-muted-foreground">
              A product idea is only the beginning. There’s the design, the shop, the listing, the promotion and the work that follows every order. DoodleFleet helps organise those moving parts around your business.
            </p>
          </div>
          <div className="mt-10 grid gap-8 border-t pt-8 md:grid-cols-3 md:gap-10">
            {[
              ["A consistent brand", "Your products, shop and promotional content feel like they belong together."],
              ["A clearer process", "Understand what is being prepared, what needs your approval and what happens next."],
              ["Support beyond launch", "Keep improving products, handling orders and planning your next stage."],
            ].map(([title, description]) => (
              <div key={title}>
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-base leading-7 text-muted-foreground">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="services" aria-labelledby="services-heading" className="border-y bg-muted py-16 sm:py-20">
        <div className={container}>
          <p className={eyebrow}>From the first idea to the everyday details</p>
          <h2 id="services-heading" className={`${sectionHeading} mt-3 max-w-2xl`}>Everything your shop needs, connected.</h2>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">Choose the support you need, from creating your first range to managing and growing an established shop. We agree the work, channels and responsibilities with you first.</p>
          <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {serviceAreas.map((service) => (
              <article key={service.id} id={service.id} className="rounded-2xl border bg-card p-6 text-card-foreground sm:p-7">
                <h3 className="text-xl leading-snug font-semibold tracking-tight">{service.title}</h3>
                <p className="mt-3 text-base leading-7 text-muted-foreground">{service.description}</p>
                <ul className="mt-5 space-y-3">
                  {service.points.map((point) => (
                    <li key={point} className="flex items-start gap-2.5 text-base leading-7">
                      <Check className="mt-1.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
                <Suspense fallback={<p className="mt-5 text-sm text-muted-foreground">Checking reviewed examples...</p>}><ServicePortfolio service={service.id} /></Suspense>
                {service.note && <p className="mt-5 border-t pt-4 text-sm leading-6 text-muted-foreground">{service.note}</p>}
              </article>
            ))}
          </div>
          <aside className="mt-8 rounded-xl border border-input bg-background p-6 sm:flex sm:gap-10 sm:p-7" aria-labelledby="workspace-heading">
            <h3 id="workspace-heading" className="max-w-xs shrink-0 text-xl leading-snug font-semibold">{workspaceSummary.title}</h3>
            <div className="mt-3 sm:mt-0">
              <p className="text-base leading-7 text-muted-foreground">{workspaceSummary.description}</p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{workspaceSummary.note}</p>
            </div>
          </aside>
        </div>
      </section>

      <section id="example" aria-labelledby="example-heading" className="py-16 sm:py-20">
        <div className={container}>
          <div className="mb-9 max-w-3xl">
            <p className={eyebrow}>A closer look</p>
            <h2 id="example-heading" className={`${sectionHeading} mt-3`}>One design. A connected journey from product to customer.</h2>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">Meet Sunday Stems, our example art print. The approved artwork and product details guide each step, from the first mockup to the order notes and matching promotion.</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">This illustrates how an agreed service could work. The full journey is not automated by the current workspace.</p>
          </div>
          <ProductJourney />
        </div>
      </section>

      <section id="how-it-works" aria-labelledby="process-heading" className="border-y bg-muted py-16 sm:py-20">
        <div className={container}>
          <p className={eyebrow}>How it works</p>
          <h2 id="process-heading" className={`${sectionHeading} mt-3 max-w-2xl`}>A clear path from your idea to your next stage.</h2>
          <ol className="mt-10 grid list-inside list-decimal gap-8 marker:font-semibold marker:text-primary md:grid-cols-2 lg:grid-cols-4">
            {processSteps.map((step) => (
              <li key={step.title} className="border-t border-input pt-5">
                <h3 className="inline text-lg font-semibold">{step.title}</h3>
                <p className="mt-3 text-base leading-7 text-muted-foreground">{step.description}</p>
              </li>
            ))}
          </ol>
          <div className="mt-9"><EnquiryLink /></div>
        </div>
      </section>

      <section id="channels" aria-labelledby="channels-heading" className="py-16 sm:py-20">
        <div className={container}>
          <p className={eyebrow}>Channels &amp; promotion</p>
          <h2 id="channels-heading" className={`${sectionHeading} mt-3 max-w-2xl`}>Sell in the right places. Promote with purpose.</h2>
          <div className="mt-10 grid gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <h3 className="text-xl font-semibold">Where customers can buy</h3>
              <p className="mt-3 text-base leading-7 text-muted-foreground">These are the channels we’re planning support around. We confirm suitable assisted work before you commit to a plan.</p>
              <div className="mt-6 divide-y rounded-2xl border px-5 sm:px-6">
                {salesChannels.map((channel) => (
                  <div key={channel.name} className="py-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-lg font-semibold">{channel.name}</h4>
                      <Suspense fallback={<span className="text-sm text-muted-foreground">Checking support...</span>}><ChannelPortfolioStatus channel={channel.name.toLowerCase()} /></Suspense>
                    </div>
                    <p className="mt-3 text-base leading-7 text-muted-foreground">{channel.description}</p>
                    <Suspense fallback={<p className="mt-3 text-sm text-muted-foreground">Checking channel evidence...</p>}><ChannelPortfolioEvidence channel={channel.name.toLowerCase()} /></Suspense>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="text-xl font-semibold">How customers can discover you</h3>
              <div className="mt-6 space-y-6">
                {promotions.map((promotion) => (
                  <div key={promotion.id} className="border-l-2 border-primary pl-5">
                    <h4 className="text-lg font-semibold">{promotion.title}</h4>
                    <p className="mt-2 text-base leading-7 text-muted-foreground">{promotion.description}</p>
                  </div>
                ))}
              </div>
              <p className="mt-6 rounded-xl bg-muted p-5 text-sm leading-6 text-muted-foreground">{promotionScopeNote}</p>
            </div>
          </div>
        </div>
      </section>

      <section id="support" aria-labelledby="support-heading" className="border-y bg-muted py-16 sm:py-20">
        <div className={container}>
          <p className={eyebrow}>Ways to work together</p>
          <h2 id="support-heading" className={`${sectionHeading} mt-3`}>Support for the stage you’re at.</h2>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">Start with the work that matters to your business. These are areas of support; the scope and costs are agreed around your shop.</p>
          <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {supportOptions.map((option) => (
              <article key={option.id} className="rounded-xl border bg-card p-6 text-card-foreground">
                <h3 className="text-2xl font-semibold tracking-tight">{option.title}</h3>
                <p className="mt-3 text-base leading-7 text-muted-foreground">{option.description}</p>
              </article>
            ))}
          </div>
          <div className="mt-8"><EnquiryLink>Find the right support for your shop</EnquiryLink></div>
        </div>
      </section>

      <section id="your-business" aria-labelledby="ownership-heading" className="marketing-dark bg-background py-16 text-foreground sm:py-20">
        <div className={`${container} grid gap-9 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20`}>
          <div>
            <p className="text-sm font-semibold tracking-wide text-secondary">Built around you</p>
            <h2 id="ownership-heading" className={`${sectionHeading} mt-3`}>Your business stays yours.</h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">You bring the direction. We agree the work together, with clear decisions, responsibilities and room for your creative input.</p>
          </div>
          <ul className="divide-y border-t">
            {ownershipPrinciples.map((principle) => (
              <li key={principle} className="flex items-start gap-3 py-5 text-base leading-7">
                <Check className="mt-1.5 size-4 shrink-0 text-secondary" aria-hidden="true" />
                <span>{principle}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="faqs" aria-labelledby="faq-heading" className="py-16 sm:py-20">
        <div className={`${container} grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20`}>
          <div>
            <p className={eyebrow}>A few useful answers</p>
            <h2 id="faq-heading" className={`${sectionHeading} mt-3`}>Before we get started.</h2>
            <p className="mt-5 max-w-sm text-base leading-7 text-muted-foreground">A new idea, an established range or a shop that needs a fresh direction — there’s more than one place to begin.</p>
          </div>
          <div className="min-w-0 divide-y border-y">
            {faqs.map((faq) => (
              <details key={faq.question} className="group">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-5 rounded-md py-5 text-base leading-7 font-semibold hover:text-primary [&::-webkit-details-marker]:hidden">
                  {faq.question}<Plus className="size-5 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                <p className="pr-5 pb-6 text-base leading-7 text-muted-foreground">{faq.answer}</p>
              </details>
            ))}
            <p className="py-5 text-base"><Link className="inline-flex min-h-11 items-center rounded-md font-medium text-primary underline underline-offset-4" href="/#enquiry">Tell us about your shop</Link></p>
          </div>
        </div>
      </section>

      <section id="enquiry" aria-labelledby="enquiry-heading" className="border-t bg-muted py-16 sm:py-20">
        <div className={`${container} grid items-start gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20`}>
          <div className="max-w-lg">
            <p className={eyebrow}>Your next step</p>
            <h2 id="enquiry-heading" className={`${sectionHeading} mt-3`}>Let’s build the next stage of your shop.</h2>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">Tell us what you want to create, what you already have and where you need help. We’ll use that to shape a practical next step.</p>
            <p className="mt-5 text-base leading-7 text-muted-foreground">You can start with an idea or share a shop you already run. We agree the scope and costs before work begins.</p>
          </div>
          <div className="min-w-0 rounded-2xl border bg-card p-5 text-card-foreground sm:p-8">
            <Suspense fallback={<p role="status" className="py-10 text-base text-muted-foreground">Preparing the enquiry form…</p>}>
              <AvailableEnquiryForm />
            </Suspense>
          </div>
        </div>
      </section>
    </main>
  );
}
