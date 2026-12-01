"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { AuthError, requireSellerSession } from "@/lib/auth/session";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export async function acceptServiceInvitation(_previous: { error?: string }, data: FormData): Promise<{ error?: string }> {
  let workspaceId: string;
  try {
    const { user } = await requireSellerSession();
    const selected = data.get("workspaceId");
    if (selected !== null && typeof selected !== "string") return { error: "Choose your own workspace before accepting." };
    const accepted = await getServiceDeskService().acceptInvitation(user, data.get("token"), { workspaceId: selected || null });
    workspaceId = accepted.workspaceId;
  } catch (error) {
    if (error instanceof AuthError || error instanceof ServiceDeskError) return { error: error.message };
    return { error: "This invitation could not be accepted. Please try again." };
  }
  revalidatePath("/dashboard");
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath("/service/enquiries");
  redirect(`/workspaces/${encodeURIComponent(workspaceId)}`);
}
