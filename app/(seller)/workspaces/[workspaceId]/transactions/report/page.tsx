import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TransactionReportView } from "@/components/transactions/report";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Period reconciliation | DoodleFleet", robots: { index: false, follow: false } };
type Props = {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function Report({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const filters = await searchParams;
  const data = await (async () => {
    try { return await getTransactionService().report(user, workspaceId, filters); }
    catch (error) {
      if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound();
      throw error;
    }
  })();
  return <TransactionReportView data={data} />;
}

export default function TransactionReportPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Preparing the period report...</p>}><Report {...props} /></Suspense>;
}
