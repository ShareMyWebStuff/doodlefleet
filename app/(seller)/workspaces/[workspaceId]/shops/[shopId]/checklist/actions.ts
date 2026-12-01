"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { executeShopChecklistCommand, shopChecklistCommand } from "@/lib/workspaces/shop-checklist-commands";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export type ChecklistActionState = { error?: string; success?: string };
export async function initializeShopChecklist(_previous: ChecklistActionState, form: FormData): Promise<ChecklistActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  const shopId = String(form.get("shopId") ?? "");
  let market: string;
  try {
    const { user } = await requireSession();
    const result = await getShopChecklistService().initialize(user, workspaceId, shopId, { market: form.get("market") });
    market = result.market.code;
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError) return { error: error.message };
    return { error: "The shop checklist could not be opened. Please try again." };
  }
  const path = "/workspaces/" + workspaceId + "/shops/" + shopId + "/checklist";
  revalidatePath(path);
  revalidatePath("/workspaces/" + workspaceId + "/shop-checklists");
  revalidatePath("/workspaces/" + workspaceId + "/shops/" + shopId + "/setup");
  redirect(path + "?market=" + encodeURIComponent(market));
}
export async function updateShopChecklist(_previous: ChecklistActionState, form: FormData): Promise<ChecklistActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  const shopId = String(form.get("shopId") ?? "");
  const itemId = String(form.get("itemId") ?? "");
  let openVersion: number | null = null;
  try {
    const { user } = await requireSession();
    const action = shopChecklistCommand(form.get("action"));
    const payload = action === "save" ? {
      action, revision: Number(form.get("revision")), externalService: form.get("externalService"), externalUrl: form.get("externalUrl"), reviewerId: form.get("reviewerId"),
      details: Object.fromEntries([...form.entries()].filter(([key]) => key.startsWith("detail.")).map(([key, value]) => [key.slice(7), value || null])),
    } : action === "complete" ? {
      action, revision: Number(form.get("revision")), disposition: form.get("disposition"), completionDate: form.get("completionDate"), evidenceReference: form.get("evidenceReference"), notApplicableReason: form.get("notApplicableReason"),
    } : action === "reopen" ? { action, revision: Number(form.get("revision")) }
      : { action, version: Number(form.get("version")), decision: form.get("decision"), comments: form.get("comments") };
    const result = await executeShopChecklistCommand(user, workspaceId, shopId, itemId, payload);
    if (action === "complete" && result && typeof result === "object" && "version" in result && typeof result.version === "number") openVersion = result.version;
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError) return { error: error.message };
    return { error: "Your checklist could not be updated. Please try again." };
  }
  const path = "/workspaces/" + workspaceId + "/shops/" + shopId + "/checklist";
  revalidatePath(path);
  revalidatePath(path + "/" + itemId);
  revalidatePath("/workspaces/" + workspaceId + "/shop-checklists");
  revalidatePath("/workspaces/" + workspaceId + "/shops/" + shopId + "/setup");
  if (openVersion !== null) redirect(path + "/" + itemId + "?version=" + openVersion);
  return { success: "Checklist updated." };
}
