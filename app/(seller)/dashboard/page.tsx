import { Suspense } from "react";
import { WorkspaceHome } from "@/components/seller/workspace-home";
import { requireSellerPage } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { resolvePersonalWorkspace } from "@/lib/data/workspaces";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { createHomeRepository } from "@/lib/workspaces/home";

export const metadata = { title: "Home | PeppyPress", robots: { index: false, follow: false } };

async function PersonalHome() {
  const { user } = await requireSellerPage();
  const database = getDatabase();
  const personal = await resolvePersonalWorkspace(database, user);
  const repository = createHomeRepository(database);
  const home = await repository.get(user, personal.id);
  const milestoneOptions = home.permissions.canManageMilestone ? await repository.milestoneOptions(user, personal.id) : null;
  const workspaces = await listAccessibleWorkspaces(database, user);
  return <WorkspaceHome home={home} workspaces={workspaces} user={user} isPersonal milestoneOptions={milestoneOptions} />;
}

export default function DashboardPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading Home...</p>}><PersonalHome /></Suspense>;
}
