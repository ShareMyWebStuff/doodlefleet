"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { EtsyConfigurationError } from "@/lib/etsy/config";
import { EtsyProviderError } from "@/lib/etsy/provider";
import { etsyConnectionCommand, executeEtsyConnectionCommand } from "@/lib/etsy/commands";
import { etsyConnectionPath } from "@/lib/etsy/http";

export type EtsyActionState = { error?: string; success?: string };
export async function updateEtsyConnection(_previous: EtsyActionState, form: FormData): Promise<EtsyActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  const shopId = String(form.get("shopId") ?? "");
  let authorizationUrl: string | null = null;
  let connected = false;
  let action: string;
  try {
    const session = await requireSession();
    action = etsyConnectionCommand(form.get("action"));
    const result = await executeEtsyConnectionCommand(session.user, session.session.id, workspaceId, shopId, { action, ...(action === "confirm" ? { attemptId: form.get("attemptId") } : {}) });
    if (action.startsWith("start") && result && "authorizationUrl" in result) authorizationUrl = result.authorizationUrl;
    if (action === "confirm" && result && "connection" in result) connected = result.connection.status === "connected";
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError || error instanceof EtsyConfigurationError || error instanceof EtsyProviderError) return { error: error.message };
    return { error: "The Etsy connection could not be updated. Please try again." };
  }
  revalidatePath(etsyConnectionPath(workspaceId, shopId));
  revalidatePath(`/workspaces/${workspaceId}/shops/${shopId}/setup`);
  revalidatePath(`/workspaces/${workspaceId}/shops`);
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath("/dashboard");
  if (authorizationUrl !== null) redirect(authorizationUrl);
  if (connected) redirect(`/workspaces/${workspaceId}/shops/${shopId}/listings`);
  return { success: action === "disconnect" ? "Etsy disconnected. Local drafts and shop setup are retained." : "The latest Etsy connection status is shown above." };
}
