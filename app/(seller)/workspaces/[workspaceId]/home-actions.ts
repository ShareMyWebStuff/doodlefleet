"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createHomeRepository } from "@/lib/workspaces/home";

export type MilestoneState = { error?: string; success?: string };

export async function designateLaunchMilestone(_previous: MilestoneState, data: FormData): Promise<MilestoneState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  try {
    const { user } = await requireSession();
    await createHomeRepository(getDatabase()).setMilestone(user, workspaceId, { taskId: data.get("taskId") || null });
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "The launch milestone could not be saved. Please try again." };
  }
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath("/dashboard");
  return { success: "Launch milestone saved." };
}
