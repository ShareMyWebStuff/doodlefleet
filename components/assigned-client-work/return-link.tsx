import Link from "next/link";
import { safeDeskReturnTo } from "@/lib/assigned-client-work/links";

export function ServiceDeskReturn({ workspaceId, merchantName, returnTo }: { workspaceId: string; merchantName: string; returnTo: unknown }) {
  const href = safeDeskReturnTo(returnTo);
  if (!href) return null;
  return <nav aria-label="Assigned client work context" data-workspace-id={workspaceId} className="mx-auto mb-5 w-full max-w-6xl rounded-lg border bg-card p-4 text-card-foreground"><p className="font-semibold [overflow-wrap:anywhere]">Merchant: {merchantName}</p><Link href={href} prefetch={false} className="mt-2 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to service desk</Link></nav>;
}
