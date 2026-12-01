import { Suspense } from "react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { SellerFooter } from "@/components/seller/seller-footer";
import { SignOutButton } from "@/components/sign-out-button";
import { requireIntakePage } from "@/lib/service-desk/pages";

async function ServiceLayoutContent({ children }: { children: React.ReactNode }) {
  const { user } = await requireIntakePage();
  return <div className="flex min-h-dvh flex-1 flex-col bg-background text-foreground">
    <a href="#main-content" className="absolute top-2 left-4 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0">Skip to enquiries</a>
    <header className="seller-workspace-chrome border-b">
      <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8"><Brand /><SignOutButton /></div>
      <nav aria-label="Service desk navigation" className="mx-auto flex max-w-7xl flex-wrap gap-x-6 px-4 sm:px-6 lg:px-8">
        <Link href="/service/enquiries" prefetch={false} className="inline-flex min-h-12 items-center border-b-2 border-secondary py-3 font-medium text-secondary">Service desk → Enquiries</Link>
        <Link href={user.role === "admin" ? "/admin" : "/dashboard"} prefetch={false} className="inline-flex min-h-12 items-center py-3 text-sm underline underline-offset-4">{user.role === "admin" ? "Admin home" : "Personal Home"}</Link>
      </nav>
    </header>
    {children}
    <SellerFooter />
  </div>;
}

export default function ServiceLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6">Checking intake access…</p>}><ServiceLayoutContent>{children}</ServiceLayoutContent></Suspense>;
}
