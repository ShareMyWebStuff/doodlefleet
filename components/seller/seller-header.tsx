"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";
import { SellerDesktopNavigation, SellerMobileNavigation, type SellerTarget } from "@/components/seller/seller-navigation";

export function SellerHeader() {
  const pathname = usePathname();
  const [target, setTarget] = useState<SellerTarget>("main");

  useEffect(() => {
    function syncTarget() {
      const hash = window.location.hash;
      setTarget(hash === "#your-listings" ? "your-listings" : hash === "#create-draft" ? "create-draft" : "main");
    }

    syncTarget();
    window.addEventListener("hashchange", syncTarget);
    window.addEventListener("popstate", syncTarget);
    return () => {
      window.removeEventListener("hashchange", syncTarget);
      window.removeEventListener("popstate", syncTarget);
    };
  }, []);

  const workRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/work(?:\/[a-zA-Z0-9_-]+)?$/);
  const approvalRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/approvals(?:\/[a-zA-Z0-9_-]+)?$/);
  const workspaceRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)(?:\/|$)/);
  const navigation = {
    activeTarget: approvalRoute || pathname === "/approvals" ? "approvals" as const : workRoute || pathname === "/work" ? "work" as const : pathname === "/settings/people" ? "people" as const : pathname === "/dashboard" ? target : null,
    onSelect: setTarget,
    workHref: workRoute ? `/workspaces/${workRoute[1]}/work` : "/work",
    approvalsHref: workspaceRoute ? `/workspaces/${workspaceRoute[1]}/approvals` : "/approvals",
  };

  return (
    <header className="seller-workspace-chrome shrink-0 border-b">
      <div className="mx-auto flex min-h-20 w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-col items-start gap-y-1 sm:flex-row sm:items-center sm:gap-x-5">
          <Brand />
          <span className="pl-1.5 text-sm font-medium text-muted-foreground sm:border-l sm:pl-5">Seller workspace</span>
        </div>
        <div className="hidden md:block"><SignOutButton /></div>
        <SellerMobileNavigation {...navigation} />
      </div>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8"><SellerDesktopNavigation {...navigation} /></div>
    </header>
  );
}
