import { Suspense } from "react";
import { notFound } from "next/navigation";
import { WorkspaceHome } from "@/components/seller/workspace-home";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createHomeRepository } from "@/lib/workspaces/home";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { listSellerShopChoices } from "@/lib/shops/navigation";

export const metadata = { title: "Workspace Home | DoodleFleet", robots: { index: false, follow: false } };

async function SharedHome({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const database = getDatabase();
  const repository = createHomeRepository(database);
  const data = await (async () => {
    try {
      const home = await repository.get(user, workspaceId);
      const milestoneOptions = !home.isEmpty && home.permissions.canManageMilestone ? await repository.milestoneOptions(user, workspaceId) : null;
      const shopEntry = home.permissions.canManageShop ? { hasConnectedShop: (await listSellerShopChoices(database, user)).some((shop) => shop.workspaceId === workspaceId && shop.connected) } : undefined;
      return { home, milestoneOptions, shopEntry };
    } catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  return <WorkspaceHome {...data} user={user} isPersonal={false} />;
}

export default function WorkspacePage(props: { params: Promise<{ workspaceId: string }> }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading workspace Home...</p>}><SharedHome {...props} /></Suspense>;
}
