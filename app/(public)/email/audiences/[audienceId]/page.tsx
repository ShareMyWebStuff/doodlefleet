import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PublicEmailSignup } from "@/components/marketing-email/public-forms";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
export const metadata = { title: "Choose merchant emails | DoodleFleet", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
type Props = { params: Promise<{ audienceId: string }> };
async function Content({ params }: Props) {
  const { audienceId } = await params;
  const audience = await (async () => { try { return await getMarketingEmailService().getPublicAudience(audienceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6"><p className="text-sm font-medium text-primary">Optional merchant emails</p><h1 className="mt-3 text-3xl font-semibold [overflow-wrap:anywhere]">Hear from {audience.merchantName}</h1><p className="mt-3 text-lg [overflow-wrap:anywhere]">{audience.name}</p><p className="mt-3 text-sm">Choose the emails you want from this merchant. We will send a confirmation link to check that the email address belongs to you.</p><PublicEmailSignup audience={audience} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading merchant email choices...</p>}><Content {...props} /></Suspense>; }
