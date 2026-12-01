"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { briefFormCommand, executeBriefCommand } from "@/lib/workspaces/brief-commands";
import { getBriefService } from "@/lib/workspaces/brief-runtime";

export type BriefActionState = { error?: string; success?: string };
export async function createWorkspaceBrief(_previous: BriefActionState, form: FormData): Promise<BriefActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  let briefId: string;
  try {
    const { user } = await requireSession();
    const record = await getBriefService().create(user, workspaceId, { title: form.get("title") });
    briefId = record.id;
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError) return { error: error.message };
    return { error: "The brief could not be started. Please try again." };
  }
  revalidatePath("/workspaces/" + workspaceId + "/brand-range");
  redirect("/workspaces/" + encodeURIComponent(workspaceId) + "/brand-range/" + encodeURIComponent(briefId));
}
export async function updateWorkspaceBrief(_previous: BriefActionState, form: FormData): Promise<BriefActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  const briefId = String(form.get("briefId") ?? "");
  let openVersion: number | null = null;
  try {
    const { user } = await requireSession();
    const payload = briefFormCommand(form);
    const action = payload.action;
    const result = await executeBriefCommand(user, workspaceId, briefId, payload);
    if (action === "submit" && result && typeof result === "object" && "version" in result && typeof result.version === "number") openVersion = result.version;
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError) return { error: error.message };
    return { error: "Your brief could not be updated. Please try again." };
  }
  const path = "/workspaces/" + workspaceId + "/brand-range";
  revalidatePath(path);
  revalidatePath(path + "/" + briefId);
  revalidatePath("/workspaces/" + workspaceId + "/work");
  if (openVersion !== null) redirect(path + "/" + briefId + "?version=" + openVersion);
  return { success: "Brief updated." };
}
