"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireSession } from "@/lib/auth/session";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getInvitationService } from "@/lib/workspaces/runtime";

export type PeopleFormState = { error?: string; success?: string };

export async function managePeople(_previous: PeopleFormState, data: FormData): Promise<PeopleFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  let success = "Permissions updated.";
  try {
    const { user } = await requireSession();
    const service = getInvitationService();
    const id = String(data.get("id") ?? "");
    switch (data.get("intent")) {
      case "invite": {
        const result = await service.invite(user, workspaceId, data.get("email"), data.get("role"));
        success = result.deliveryFailed ? "Invitation saved, but the email could not be delivered. Use Resend to retry with a new link." : "Invitation email sent.";
        break;
      }
      case "resend": {
        const result = await service.resend(user, workspaceId, id);
        success = result.deliveryFailed ? "The email could not be delivered. Use Resend to retry." : "A new invitation link was sent. The previous link no longer works.";
        break;
      }
      case "cancel": await service.cancel(user, workspaceId, id); success = "Invitation cancelled. Its link no longer works."; break;
      case "revoke": await service.revoke(user, workspaceId, id); success = "Access revoked. The person's next server request will be denied."; break;
      default: throw new WorkspaceAccessError(400, "Choose a valid action.");
    }
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "The change could not be saved. Please try again." };
  }
  revalidatePath("/settings/people");
  revalidatePath(`/workspaces/${workspaceId}`);
  return { success };
}
