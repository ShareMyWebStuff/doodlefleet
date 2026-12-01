"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createShopRepository } from "@/lib/workspaces/shops";

export async function saveLocalShop(_previous: { error?: string }, data: FormData): Promise<{ error?: string }> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  let homeHref: string;
  try {
    const { user } = await requireSession();
    await createShopRepository(getDatabase()).create(user, workspaceId, { name: data.get("name") });
    // Successful creation proves this actor owns the workspace; PP-002 gives
    // every owner one personal workspace served by /dashboard.
    homeHref = "/dashboard";
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "Your local shop could not be saved. Please try again." };
  }
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath(`/workspaces/${workspaceId}/shops/setup`);
  revalidatePath("/dashboard");
  redirect(homeHref);
}
