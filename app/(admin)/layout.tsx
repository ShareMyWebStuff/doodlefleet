import { Suspense } from "react";
import Link from "next/link";

import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";
import { requireAdminPage } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { hasIntakePermission } from "@/lib/service-desk/access";
import { getServicePlanService } from "@/lib/service-plans/runtime";

async function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdminPage();
  const intakeAccess = await hasIntakePermission(getDatabase(), user);
  const servicePlanAccess = await getServicePlanService().navigation(user);
  return (
    <>
      <header className="border-b bg-background">
        <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Brand />
          <div className="flex flex-wrap items-center gap-4">
            {intakeAccess && <Link href="/service/enquiries" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">Service enquiries</Link>}
            {servicePlanAccess.hasPlans && <Link href="/work/service-plan" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">Service plan</Link>}
            <SignOutButton />
          </div>
        </div>
      </header>
      {children}
    </>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Checking administrator access…</p>}><AdminLayoutContent>{children}</AdminLayoutContent></Suspense>;
}
