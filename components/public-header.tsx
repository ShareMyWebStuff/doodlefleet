import { Suspense } from "react";

import { Brand } from "@/components/brand";
import { DesktopNavigation, NavbarActions } from "@/components/public-navbar";

export function PublicHeader() {
  return (
    <header className="public-header sticky top-0 z-40 border-b bg-background">
      <a
        href="#main-content"
        className="absolute top-2 left-4 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0"
      >
        Skip to content
      </a>
      <div className="mx-auto grid min-h-20 w-full max-w-7xl grid-cols-[1fr_auto] items-center gap-3 px-4 sm:px-6 lg:px-8 xl:grid-cols-[1fr_auto_1fr] xl:gap-6">
        <Brand />
        <Suspense fallback={<div className="hidden xl:block" aria-hidden="true" />}><DesktopNavigation /></Suspense>
        <Suspense fallback={<div className="h-11 w-20" aria-hidden="true" />}><NavbarActions /></Suspense>
      </div>
    </header>
  );
}
