"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { ServicePlanError } from "@/lib/service-plans/access";
import { executePlanCommand, planFormCommand } from "@/lib/service-plans/commands";

export type PlanActionState = { error?: string; success?: string };
export async function updateServicePlan(_previous: PlanActionState, data: FormData): Promise<PlanActionState> {
  const engagementId = String(data.get("engagementId") ?? "");
  let savedVersion: number | null = null;
  try {
    const { user } = await requireSession();
    const input = planFormCommand(data);
    const result = await executePlanCommand(user, engagementId, input);
    if (input.action === "save" && result && typeof result === "object" && "version" in result && typeof result.version === "number") savedVersion = result.version;
  } catch (error) {
    if (error instanceof ServicePlanError || error instanceof AuthError) return { error: error.message };
    return { error: "Your service plan could not be saved. Please try again." };
  }
  revalidatePath("/work/service-plan");
  revalidatePath("/work/service-plan/" + engagementId);
  if (savedVersion !== null) redirect("/work/service-plan/" + encodeURIComponent(engagementId) + "?version=" + savedVersion);
  return { success: "Service plan updated." };
}
