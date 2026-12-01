"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createShopRepository } from "@/lib/workspaces/shops";

export async function saveLocalShop(_previous: { error?: string }, data: FormData): Promise<{ error?: string }> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  let setupHref: string;
  try {
    const { user } = await requireSession();
    const shop = await createShopRepository(getDatabase()).create(user, workspaceId, { name: data.get("name") });
    setupHref = `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shop.id)}/setup`;
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "Your local shop could not be saved. Please try again." };
  }
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath(`/workspaces/${workspaceId}/shops/setup`);
  revalidatePath(`/workspaces/${workspaceId}/shops`);
  revalidatePath("/dashboard");
  redirect(setupHref);
}
