import { cacheLife } from "next/cache";
import Link from "next/link";

import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { footerGroups, footerLegalLinks } from "@/lib/public-footer";
import { hasDestination, publicNavigation } from "@/lib/public-navigation";
import { cn } from "@/lib/utils";

const footerLinkClassName =
  "inline-flex min-h-11 min-w-11 items-center rounded-md py-2 text-sm leading-6 text-muted-foreground underline-offset-4 transition-colors hover:text-secondary hover:underline focus-visible:text-secondary";

export async function PublicFooter() {
  "use cache";
  // Refresh the static footer hourly so the year can roll over without a deploy.
  cacheLife("hours");

  const year = new Date().getUTCFullYear();
  const signup = publicNavigation.account.signup;

  return (
    <footer className="public-footer mt-auto border-t bg-background text-foreground">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 py-12 sm:py-14 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-20">
          <div className="flex max-w-sm flex-col items-start">
            <Brand />
            <p className="mt-4 text-base leading-7 text-muted-foreground">
              From your first product design to your next order.
            </p>
            {hasDestination(signup) && (
              <Button asChild variant="secondary" className="mt-6 h-11 px-5 text-sm">
                <Link href={signup.href}>{signup.label}</Link>
              </Button>
            )}
          </div>

          {footerGroups.length > 0 && (
            <nav
              aria-label="Footer navigation"
              className={cn(
                "grid content-start gap-x-8 gap-y-8",
                footerGroups.length > 1 && "min-[360px]:grid-cols-2",
                footerGroups.length > 2 && "md:grid-cols-3",
              )}
            >
              {footerGroups.map((group) => (
                <div key={group.id} className="min-w-0">
                  <h2 id={`footer-${group.id}`} className="mb-3 text-base font-semibold">
                    {group.label}
                  </h2>
                  <ul aria-labelledby={`footer-${group.id}`} className="space-y-1">
                    {group.links.map((link) => (
                      <li key={link.label}>
                        <Link href={link.href} className={footerLinkClassName}>
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t py-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-sm leading-6 text-muted-foreground">
            &copy; {year} PeppyPress. All rights reserved.
          </p>
          {footerLegalLinks.length > 0 && (
            <nav aria-label="Legal">
              <ul className="flex flex-wrap gap-x-6 gap-y-1">
                {footerLegalLinks.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className={footerLinkClassName}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}
