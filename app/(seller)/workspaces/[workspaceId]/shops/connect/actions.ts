"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { EtsyConfigurationError } from "@/lib/etsy/config";
import { EtsyProviderError } from "@/lib/etsy/provider";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";

export async function connectShopFromHome(_previous: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const workspaceId = String(form.get("workspaceId") ?? ""), existingShopId = String(form.get("shopId") ?? "");
  let authorizationUrl: string;
  try {
    const session = await requireSession();
    const result = await getEtsyConnectionService().startOnboarding(session.user, workspaceId, session.session.id, existingShopId || undefined);
    authorizationUrl = result.authorizationUrl;
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError || error instanceof EtsyConfigurationError || error instanceof EtsyProviderError) return { error: error.message };
    return { error: "The Etsy connection could not start. Please try again." };
  }
  revalidatePath(`/workspaces/${workspaceId}/shops`);
  revalidatePath("/dashboard");
  redirect(authorizationUrl);
}
