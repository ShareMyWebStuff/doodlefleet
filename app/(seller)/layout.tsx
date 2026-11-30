import { Suspense } from "react";

import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";
import { requireSellerPage } from "@/lib/auth/session";

async function SellerLayoutContent({ children }: { children: React.ReactNode }) {
  await requireSellerPage();
  return (
    <>
      <header className="border-b bg-background">
        <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Brand />
          <SignOutButton />
        </div>
      </header>
      {children}
    </>
  );
}

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Checking your account…</p>}><SellerLayoutContent>{children}</SellerLayoutContent></Suspense>;
}
