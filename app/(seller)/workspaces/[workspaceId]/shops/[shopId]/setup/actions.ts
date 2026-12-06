"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { executeShopSetupCommand, shopSetupCommand } from "@/lib/workspaces/shop-setup-commands";

export type ShopSetupActionState = { error?: string; success?: string };
function rows(form: FormData, columns: string[]): string[][] {
  const values = columns.map((column) => form.getAll(column));
  if (values.some((column) => column.length !== values[0].length) || values.flat().some((value) => typeof value !== "string")) throw new WorkspaceAccessError(400, "Provide each shop setting in its own row.");
  return values[0].map((_, index) => values.map((column) => String(column[index])));
}
export async function updateShopSetup(_previous: ShopSetupActionState, form: FormData): Promise<ShopSetupActionState> {
  const workspaceId = String(form.get("workspaceId") ?? "");
  const shopId = String(form.get("shopId") ?? "");
  let action: string;
  try {
    const { user } = await requireSession();
    action = shopSetupCommand(form.get("action"));
    const payload = action === "save" ? {
      action, revision: Number(form.get("revision")), channel: form.get("channel"),
      content: {
        sections: rows(form, ["sectionId", "sectionTitle"]).map(([id, title]) => ({ id, title })),
        branding: { logoReference: form.get("logoReference") || null, bannerReference: form.get("bannerReference") || null },
        about: { text: form.get("aboutText") || null, faqs: rows(form, ["faqId", "faqQuestion", "faqAnswer"]).map(([id, question, answer]) => ({ id, question, answer })) },
        delivery: { destinations: form.get("destinations") || null, processingEstimate: form.get("processingEstimate") || null },
        productOptions: rows(form, ["optionId", "optionName", "optionValues"]).map(([id, name, values]) => ({ id, name, values: values.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean) })),
      },
    } : action === "confirm" ? {
      action, requestKey: form.get("requestKey"), group: form.get("group"), fingerprint: form.get("fingerprint"), confirmationDate: form.get("confirmationDate"), reference: form.get("reference"),
    } : {
      action, requestKey: form.get("requestKey"), fingerprint: form.get("fingerprint"), device: form.get("device"), shopUrl: form.get("shopUrl"), reviewDate: form.get("reviewDate"), outcome: form.get("outcome"), issues: form.get("issues"), nextAction: form.get("nextAction"), followUpToId: form.get("followUpToId") || null,
    };
    await executeShopSetupCommand(user, workspaceId, shopId, payload);
  } catch (error) {
    if (error instanceof AuthError || error instanceof WorkspaceAccessError) return { error: error.message };
    return { error: "Your shop setup could not be updated. Please try again." };
  }
  const path = "/workspaces/" + workspaceId + "/shops";
  revalidatePath(path);
  revalidatePath(path + "/" + shopId + "/setup");
  revalidatePath("/workspaces/" + workspaceId);
  revalidatePath("/dashboard");
  return { success: action === "save" ? "Shop settings saved in DoodleFleet. Check the changes on the channel separately." : action === "confirm" ? "Channel confirmation recorded. Connection status is read from the actual connection record." : "Buyer review recorded. Earlier review evidence is retained." };
}
