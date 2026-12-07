import { Suspense } from "react";
import { WorkspaceHome } from "@/components/seller/workspace-home";
import { requireSellerPage } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { resolvePersonalWorkspace } from "@/lib/data/workspaces";
import { createHomeRepository } from "@/lib/workspaces/home";
import { listSellerShopChoices } from "@/lib/shops/navigation";

export const metadata = { title: "Home | DoodleFleet", robots: { index: false, follow: false } };

async function PersonalHome() {
  const { user } = await requireSellerPage();
  const database = getDatabase();
  const personal = await resolvePersonalWorkspace(database, user);
  const repository = createHomeRepository(database);
  const home = await repository.get(user, personal.id);
  const milestoneOptions = !home.isEmpty && home.permissions.canManageMilestone ? await repository.milestoneOptions(user, personal.id) : null;
  const hasConnectedShop = (await listSellerShopChoices(database, user)).some((shop) => shop.workspaceId === personal.id && shop.connected);
  return <WorkspaceHome home={home} user={user} isPersonal milestoneOptions={milestoneOptions} shopEntry={{ hasConnectedShop }} />;
}

export default function DashboardPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading Home...</p>}><PersonalHome /></Suspense>;
}
