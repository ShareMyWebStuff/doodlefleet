import Link from "next/link";
import { workspaceHomeHref } from "@/lib/workspaces/home-links";

type WorkspaceChoice = { id: string; name: string; ownerId: string; role: string };

export function WorkspacePicker({ workspaces, activeId, userId, platformRole, destination = "drafts" }: {
  workspaces: WorkspaceChoice[]; activeId: string; userId: string; platformRole?: string | null; destination?: "storefront-pilots" | "ebay-pilots" | "paid-campaigns" | "email-audience" | "product-feeds" | "content-calendar" | "drafts" | "work" | "approvals" | "brand-range" | "brand-range/guide" | "shop-checklists" | "shops" | "artwork" | "jobs" | "mockup-templates" | "scene-images" | "media-packs" | "personalisation-templates" | "products" | "suppliers" | "collections" | "pricing" | "connections" | "listings" | "listing-profiles" | "publishing" | "sync-conflicts" | "launch-checklists" | "orders" | "proofs";
}) {
  return (
    <nav aria-label="Your workspaces" className="my-6 rounded-xl border bg-card p-4 text-card-foreground">
      <p className="text-sm font-semibold">Open a workspace</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {workspaces.filter((workspace) => destination === "artwork" || (destination === "storefront-pilots" || destination === "ebay-pilots" || destination === "paid-campaigns" || destination === "email-audience" || destination === "product-feeds" || destination === "mockup-templates" || destination === "scene-images" || destination === "media-packs" || destination === "personalisation-templates" || destination === "listing-profiles" || destination === "products" || destination === "suppliers" || destination === "collections" || destination === "pricing") ? workspace.role === "owner" || workspace.role === "operator" : destination === "shops" || destination === "connections" || destination === "orders" || destination === "proofs" || (destination === "publishing" || destination === "sync-conflicts" || destination === "launch-checklists") ? workspace.role === "owner" : destination !== "shop-checklists" || workspace.role === "owner" || workspace.role === "reviewer").map((workspace) => (
          <li key={workspace.id}>
            <Link prefetch={false} href={destination !== "drafts" ? `/workspaces/${workspace.id}/${destination}` : workspaceHomeHref(workspace.id, workspace.ownerId, userId)} aria-current={workspace.id === activeId ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm hover:bg-accent aria-[current]:border-primary aria-[current]:bg-accent">
              {workspace.name}{workspace.ownerId === userId ? " (personal)" : ` (${workspace.role})`}
            </Link>
          </li>
        ))}
        {platformRole === "admin" && <li><Link href="/admin" className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm">Admin home</Link></li>}
      </ul>
    </nav>
  );
}
