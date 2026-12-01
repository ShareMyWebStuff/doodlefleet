import { Suspense } from "react";

import { SellerFooter } from "@/components/seller/seller-footer";
import { SellerHeader } from "@/components/seller/seller-header";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

async function SellerLayoutContent({ children }: { children: React.ReactNode }) {
  await requireWorkspacePageSession();
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-background text-foreground">
      <a href="#main-content" className="absolute top-2 left-4 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0">
        Skip to dashboard
      </a>
      <SellerHeader />
      <div className="flex flex-1 flex-col">{children}</div>
      <SellerFooter />
    </div>
  );
}

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Checking your account…</p>}><SellerLayoutContent>{children}</SellerLayoutContent></Suspense>;
}
