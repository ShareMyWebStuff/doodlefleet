import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { portfolioWorkspaceChoices } from "@/lib/portfolio/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Portfolio examples | DoodleFleet", robots: { index: false, follow: false } };
async function Entry() {
  const { user } = await requireWorkspacePageSession(), workspaces = await portfolioWorkspaceChoices(user);
  const chosen = workspaces.find((workspace) => workspace.role === "owner") ?? workspaces[0];
  if (chosen) redirect(`/workspaces/${chosen.id}/portfolio`);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Portfolio examples</h1><p className="mt-4">Ask the merchant owner for explicit portfolio access to the relevant workspace.</p><Link href="/dashboard" className="mt-4 inline-block text-primary underline">Return to Home</Link></main>;
}
export default function PortfolioEntry() { return <Suspense fallback={<p role="status" className="p-6">Opening portfolio examples...</p>}><Entry /></Suspense>; }
