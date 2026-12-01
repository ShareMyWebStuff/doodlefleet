"use server";

import { revalidatePath } from "next/cache";
import { requireSession, AuthError } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createDraftRepository } from "@/lib/workspaces/drafts";

export type DraftFormState = { error?: string; success?: string };

export async function saveWorkspaceDraft(_previous: DraftFormState, data: FormData): Promise<DraftFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  try {
    const { user } = await requireSession();
    const repository = createDraftRepository(getDatabase());
    const id = data.get("id");
    const input = { title: data.get("title") };
    if (typeof id === "string" && id) await repository.update(user, workspaceId, id, input);
    else await repository.create(user, workspaceId, input);
  } catch (error) {
    if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
    return { error: "Your draft could not be saved. Please try again." };
  }
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath(`/workspaces/${workspaceId}/approvals`);
  revalidatePath(`/workspaces/${workspaceId}/work`);
  const listingId = data.get("id");
  if (typeof listingId === "string" && listingId) revalidatePath(`/workspaces/${workspaceId}/listings/${listingId}`);
  revalidatePath("/dashboard");
  return { success: "Draft saved." };
}
