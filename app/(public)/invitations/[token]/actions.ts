"use server";

import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getInvitationService } from "@/lib/workspaces/runtime";

export async function acceptWorkspaceInvitation(_previous: { error?: string }, data: FormData): Promise<{ error?: string }> {
  let workspaceId: string;
  try {
    const { user } = await requireSession();
    const result = await getInvitationService().accept(user, data.get("token"));
    workspaceId = result.workspaceId;
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "This invitation could not be accepted. Please try again." };
  }
  redirect(`/workspaces/${workspaceId}`);
}
