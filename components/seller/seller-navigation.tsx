"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ClipboardList, Home, LayoutList, Menu, Package, Palette, Settings, Store, X } from "lucide-react";

import { SignOutButton } from "@/components/sign-out-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { SellerNavigationGroup, SellerNavigationLink, SellerNavigationModel } from "@/lib/seller-navigation";

type Props = { model: SellerNavigationModel; navigationKey: string; onSelect: (hash: string) => void };
const groupIcons = { home: Home, studio: Palette, catalogue: Package, listings: LayoutList, shops: Store, work: ClipboardList, account: Settings };
const linkClass = "flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent aria-[current]:bg-primary aria-[current]:text-primary-foreground";

function NavigationLink({ link, onSelect }: { link: SellerNavigationLink; onSelect: (link: SellerNavigationLink) => void }) {
  return <Link href={link.href} prefetch={false} onNavigate={() => onSelect(link)} aria-current={link.active ? link.location ? "location" : "page" : undefined} className={linkClass}>{link.label}</Link>;
}

function NavigationGroup({ group, onSelect }: { group: SellerNavigationGroup; onSelect: (link: SellerNavigationLink) => void }) {
  const Icon = groupIcons[group.id as keyof typeof groupIcons];
  if (group.id === "home") return <div className="relative [&_a]:pl-10">{Icon && <Icon aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-4" />}<NavigationLink link={group.links[0]} onSelect={onSelect} /></div>;
  return <details data-navigation-group={group.id} open={group.active} className="group/navigation">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-accent [&::-webkit-details-marker]:hidden">
      {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
      <span className="flex-1">{group.label}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open/navigation:rotate-180 motion-reduce:transition-none" />
    </summary>
    <ul className="ml-4 space-y-1 border-l pl-2">{group.links.map((link) => <li key={link.id}><NavigationLink link={link} onSelect={onSelect} /></li>)}</ul>
  </details>;
}

// Desktop and Sheet render exactly the same authorised groups and disclosures.
function GroupedNavigation({ model, onSelect }: { model: SellerNavigationModel; onSelect: (link: SellerNavigationLink) => void }) {
  return <>
    <div className="space-y-1">{model.primary.map((group) => <NavigationGroup key={group.id} group={group} onSelect={onSelect} />)}</div>
    {model.more.length > 0 && <details data-navigation-group="more-tools" open={model.more.some(({ active }) => active)} className="group/more mt-3 border-t pt-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-accent [&::-webkit-details-marker]:hidden">More tools<ChevronDown aria-hidden="true" className="size-4 transition-transform group-open/more:rotate-180 motion-reduce:transition-none" /></summary>
      <div className="mt-1 space-y-1">{model.more.map((group) => <NavigationGroup key={group.id} group={group} onSelect={onSelect} />)}</div>
    </details>}
    <section className="mt-3 space-y-1 border-t pt-3" aria-label={model.account.label}>
      <h2 className="px-3 py-2 text-xs font-semibold text-muted-foreground">{model.account.label}</h2>
      {model.account.links.map((link) => <NavigationLink key={link.id} link={link} onSelect={onSelect} />)}
    </section>
  </>;
}

export function SellerDesktopNavigation({ model, navigationKey, onSelect }: Props) {
  return <>
    <nav aria-label="Seller navigation"><GroupedNavigation key={navigationKey} model={model} onSelect={(link) => onSelect(new URL(link.href, "https://doodlefleet.invalid").hash)} /></nav>
    <div className="mt-5 border-t pt-4 [&>div]:items-stretch [&_button]:w-full"><SignOutButton /></div>
  </>;
}

export function SellerMobileNavigation({ model, navigationKey, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const destination = useRef<string | null>(null);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) {
        destination.current = null;
        setOpen(false);
      }
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return <Sheet open={open} onOpenChange={(nextOpen) => {
    if (nextOpen) destination.current = null;
    setOpen(nextOpen);
  }}>
    <SheetTrigger asChild>
      <Button type="button" variant="outline" aria-label="Open seller menu" className="h-11 shrink-0 gap-2 border-input bg-background px-3 text-sm text-foreground md:hidden"><Menu className="size-4" aria-hidden="true" />Menu</Button>
    </SheetTrigger>
    <SheetContent side="left" showCloseButton={false} className="h-dvh gap-0 overflow-y-auto bg-sidebar text-sidebar-foreground data-[side=left]:w-[min(100%,22rem)] motion-reduce:animate-none motion-reduce:transition-none"
      onCloseAutoFocus={(event) => {
        const href = destination.current;
        destination.current = null;
        if (!href) return; // Escape and Close restore focus to the opener.
        event.preventDefault();
        const url = new URL(href, window.location.origin);
        // Next focuses the new page on route changes. Same-page anchors need
        // focus after Radix removes the modal trap, even when already selected.
        if (url.pathname !== window.location.pathname) return;
        requestAnimationFrame(() => {
          const section = (url.hash && document.getElementById(url.hash.slice(1))) || document.querySelector<HTMLElement>("main");
          section?.focus({ preventScroll: true });
          section?.scrollIntoView({ block: "start", inline: "nearest" });
        });
      }}>
      <SheetHeader className="border-b p-4">
        <div className="flex items-center justify-between gap-2"><SheetTitle>Seller menu</SheetTitle><SheetClose asChild><Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Close seller menu"><X aria-hidden="true" className="size-5" /></Button></SheetClose></div>
        <SheetDescription>Open your studio, catalogue, listings and authorised tools.</SheetDescription>
      </SheetHeader>
      <nav aria-label="Seller mobile navigation" className="flex-1 p-3"><GroupedNavigation key={navigationKey} model={model} onSelect={(link) => {
        destination.current = link.href;
        onSelect(new URL(link.href, "https://doodlefleet.invalid").hash);
        setOpen(false);
      }} /></nav>
      <SheetFooter className="border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] [&>div]:items-stretch [&_button]:w-full [&_p]:text-left"><SignOutButton /></SheetFooter>
    </SheetContent>
  </Sheet>;
}
