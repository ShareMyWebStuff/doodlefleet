"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Brand } from "@/components/brand";
import { SellerDesktopNavigation, SellerMobileNavigation } from "@/components/seller/seller-navigation";
import { buildSellerNavigation, type SellerNavigationInput } from "@/lib/seller-navigation";

type Props = Omit<SellerNavigationInput, "pathname" | "hash" | "workspaceId"> & { children: React.ReactNode };

export function SellerHeader({ children, ...access }: Props) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [hash, setHash] = useState("");

  useEffect(() => {
    const syncHash = () => setHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    window.addEventListener("popstate", syncHash);
    return () => {
      window.removeEventListener("hashchange", syncHash);
      window.removeEventListener("popstate", syncHash);
    };
  }, [pathname]);

  const navigation = buildSellerNavigation({ ...access, pathname, hash, workspaceId: searchParams.get("workspace") ?? undefined });
  const navigationKey = `${pathname}?${searchParams.toString()}${hash}`;

  return <>
    <header data-seller-header className="seller-workspace-chrome relative z-30 shrink-0 border-b">
      <div className="flex h-16 items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Brand className="gap-1 [&>img]:size-8 [&>span]:text-lg sm:[&>span]:text-2xl" />
        <div className="ml-auto min-w-0 max-w-xs flex-1 md:ml-0">
          {navigation.workspaceChoices.length > 1 ? <>
            <label htmlFor="seller-workspace" className="sr-only">Switch workspace</label>
            <select
              id="seller-workspace"
              aria-label="Switch workspace"
              className="h-11 w-full min-w-0 truncate rounded-lg border border-input bg-background px-2 text-sm text-foreground sm:px-3"
              value={navigation.activeWorkspace?.id ?? ""}
              onChange={(event) => {
                const choice = navigation.workspaceChoices.find(({ id }) => id === event.target.value);
                if (choice) router.push(choice.href);
              }}
            >
              {!navigation.activeWorkspace && <option value="" disabled>Choose workspace</option>}
              {navigation.workspaceChoices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </> : <span data-active-workspace className="block truncate text-sm font-medium" title={navigation.activeWorkspace?.name}>{navigation.activeWorkspace?.name ?? "Seller workspace"}</span>}
        </div>
        <SellerMobileNavigation model={navigation} navigationKey={navigationKey} onSelect={setHash} />
      </div>
    </header>
    <div className="flex flex-1">
      <aside data-seller-sidebar className="hidden w-60 shrink-0 border-r bg-sidebar text-sidebar-foreground md:block">
        <div className="sticky top-0 flex max-h-dvh flex-col overflow-y-auto p-3">
          <SellerDesktopNavigation model={navigation} navigationKey={navigationKey} onSelect={setHash} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  </>;
}
