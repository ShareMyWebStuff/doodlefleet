"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireSession } from "@/lib/auth/session";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { enquiryFormCommand, executeEnquiryCommand } from "@/lib/service-desk/commands";

export type EnquiryActionState = { error?: string; success?: string };

export async function updateServiceEnquiry(_previous: EnquiryActionState, data: FormData): Promise<EnquiryActionState> {
  const enquiryId = String(data.get("enquiryId") ?? "");
  let deliveryFailed = false;
  try {
    const { user } = await requireSession();
    const result = await executeEnquiryCommand(user, enquiryId, enquiryFormCommand(data));
    deliveryFailed = Boolean(result && typeof result === "object" && "deliveryFailed" in result && result.deliveryFailed);
  } catch (error) {
    if (error instanceof ServiceDeskError || error instanceof AuthError) return { error: error.message };
    return { error: "This enquiry could not be updated. Please try again." };
  }
  revalidatePath("/service/enquiries");
  revalidatePath("/service/enquiries/" + enquiryId);
  return deliveryFailed ? { error: "The engagement is saved, but its invitation email could not be delivered. Use Resend invitation to retry." } : { success: "Enquiry updated." };
}
