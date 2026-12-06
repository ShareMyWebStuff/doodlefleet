"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLink, Menu, X } from "lucide-react";

import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "@/components/ui/navigation-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  hasDestination,
  navigationGroups,
  navigationLinks,
  publicNavigation,
  type AvailableLink,
} from "@/lib/public-navigation";
import { cn } from "@/lib/utils";

function ExternalLabel() {
  return (
    <>
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only"> (external website)</span>
    </>
  );
}

function AccountActions({ onNavigate }: { onNavigate?: () => void }) {
  const { login } = publicNavigation.account;
  const primary = publicNavigation.primary;

  return (
    <>
      {hasDestination(login) && (
        <Button asChild variant="ghost" className="h-11 px-4 text-sm">
          <Link href={login.href} onClick={onNavigate}>
            {login.label}
          </Link>
        </Button>
      )}
      {hasDestination(primary) && (
        <Button asChild className="h-11 px-5 text-sm">
          <Link href={primary.href} onClick={onNavigate}>
            {primary.label}
          </Link>
        </Button>
      )}
    </>
  );
}

export function DesktopNavigation() {
  const pathname = usePathname();

  return (
    <NavigationMenu
      aria-label="Main navigation"
      viewport={false}
      className="hidden xl:flex"
    >
      <NavigationMenuList className="gap-1">
        {navigationLinks.map((link) => (
          <NavigationMenuItem key={link.label}>
            <NavigationMenuLink
              asChild
              active={pathname === link.href}
              className={cn(
                navigationMenuTriggerStyle(),
                "h-11 px-4 data-active:bg-accent data-active:text-primary",
              )}
            >
              <Link href={link.href}>{link.label}</Link>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ))}
        {navigationGroups.map((group) => (
          <NavigationMenuItem key={group.label}>
            <NavigationMenuTrigger className="h-11 px-4 data-[state=open]:bg-accent data-[state=open]:text-primary">
              {group.label}
            </NavigationMenuTrigger>
            <NavigationMenuContent className="w-80 p-3 lg:w-80">
              <p className="px-3 pt-2 pb-3 text-sm leading-relaxed text-muted-foreground">
                {group.description}
              </p>
              <ul className="space-y-1">
                {group.items.map((link) => (
                  <li key={link.label}>
                    <NavigationMenuLink asChild className="block p-3">
                      <Link href={link.href}>
                        <span className="flex items-center justify-between gap-3 font-semibold">
                          {link.label}
                          {link.external && <ExternalLabel />}
                        </span>
                        {link.description && (
                          <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                            {link.description}
                          </span>
                        )}
                      </Link>
                    </NavigationMenuLink>
                  </li>
                ))}
              </ul>
            </NavigationMenuContent>
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  );
}

function MobileLink({
  link,
  active,
  onNavigate,
}: {
  link: AvailableLink;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={link.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 items-center justify-between gap-3 rounded-lg px-3 py-3 text-base font-medium hover:bg-accent",
        active && "bg-accent text-primary",
      )}
    >
      {link.label}
      {link.external && <ExternalLabel />}
    </Link>
  );
}

export function NavbarActions() {
  const [open, setOpen] = useState(false);
  const navigating = useRef(false);
  const pathname = usePathname();
  const hasAccountActions = Object.values(publicNavigation.account).some(hasDestination);

  // A resize must also release the modal's focus trap and body scroll lock.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 80rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const closeMenu = () => {
    navigating.current = true;
    setOpen(false);
  };

  return (
    <div className="justify-self-end">
      <div className="hidden items-center gap-2 xl:flex">
        <AccountActions />
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" className="h-11 gap-2 border-input px-3 text-sm xl:hidden">
            <Menu className="size-4" aria-hidden="true" />
            Menu
          </Button>
        </SheetTrigger>
        <SheetContent
          side="right"
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            if (navigating.current) event.preventDefault();
            navigating.current = false;
          }}
          className="h-dvh w-[min(100%,24rem)] gap-0 overflow-y-auto data-[side=right]:w-[min(100%,24rem)]"
        >
          <SheetHeader className="gap-3 border-b px-5 pt-6 pb-5">
            <div className="flex items-center justify-between gap-2">
              <Brand className="gap-0 [&>span]:text-2xl" onClick={closeMenu} />
              <SheetClose asChild>
                <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Close menu">
                  <X className="size-5" aria-hidden="true" />
                </Button>
              </SheetClose>
            </div>
            <SheetTitle className="sr-only">DoodleFleet navigation</SheetTitle>
            <SheetDescription>Find your way around DoodleFleet.</SheetDescription>
          </SheetHeader>
          <nav aria-label="Mobile navigation" className="flex-1 space-y-2 px-5 py-5">
            {navigationLinks.map((link) => (
              <MobileLink key={link.label} link={link} active={pathname === link.href} onNavigate={closeMenu} />
            ))}
            <Accordion type="multiple">
              {navigationGroups.map((group) => (
                <AccordionItem value={group.label} key={group.label}>
                  <AccordionTrigger className="min-h-12 items-center px-3 text-base hover:bg-accent hover:no-underline">
                    {group.label}
                  </AccordionTrigger>
                  <AccordionContent className="h-auto px-1 [&_a]:no-underline">
                    <p className="px-3 py-2 text-sm leading-relaxed text-muted-foreground">
                      {group.description}
                    </p>
                    {group.items.map((link) => (
                      <MobileLink key={link.label} link={link} active={pathname === link.href} onNavigate={closeMenu} />
                    ))}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </nav>
          {hasAccountActions && (
            <SheetFooter className="sticky bottom-0 border-t bg-background px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <AccountActions onNavigate={closeMenu} />
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
