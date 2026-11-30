"use server";

import { revalidatePath } from "next/cache";

import { requireSellerSession } from "@/lib/auth/session";
import { createOwnedResource, ResourceError } from "@/lib/data/resources";

export async function createListingAction(formData: FormData) {
  // Server Actions are independently callable: never rely on the page's guard.
  const session = await requireSellerSession();
  const title = formData.get("title");
  try {
    await createOwnedResource(session.user, "listings", { title });
  } catch (error) {
    if (error instanceof ResourceError) return { error: error.message };
    throw error;
  }
  revalidatePath("/dashboard");
  return { success: true };
}
