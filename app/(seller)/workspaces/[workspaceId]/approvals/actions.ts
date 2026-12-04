"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createApprovalRepository } from "@/lib/workspaces/approvals";

export type ApprovalFormState = { error?: string; success?: string };

function formError(error: unknown): ApprovalFormState {
  if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
  return { error: "The approval request could not be saved. Please try again." };
}

function refreshApproval(workspaceId: string, requestId: string, listingId: string | null, taskId: string, templateId?: string, supplier?: { optionId: string; sampleId: string }, pricingProfileId?: string) {
  revalidatePath("/service/assigned-work");
  revalidatePath(`/workspaces/${workspaceId}/approvals`);
  revalidatePath(`/workspaces/${workspaceId}/approvals/${requestId}`);
  if (listingId) revalidatePath(`/workspaces/${workspaceId}/listings/${listingId}`);
  revalidatePath(`/workspaces/${workspaceId}/work`);
  revalidatePath(`/workspaces/${workspaceId}/work/${taskId}`);
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath("/dashboard");
  if (pricingProfileId) {
    revalidatePath(`/workspaces/${workspaceId}/pricing`);
    revalidatePath(`/workspaces/${workspaceId}/pricing/${pricingProfileId}`);
  }
  if (supplier) {
    revalidatePath(`/workspaces/${workspaceId}/suppliers`);
    revalidatePath(`/workspaces/${workspaceId}/suppliers/options/${supplier.optionId}`);
    revalidatePath(`/workspaces/${workspaceId}/suppliers/options/${supplier.optionId}/samples/${supplier.sampleId}`);
  }
  if (templateId) {
    revalidatePath(`/workspaces/${workspaceId}/personalisation-templates`);
    revalidatePath(`/workspaces/${workspaceId}/personalisation-templates/${templateId}`);
  }
}

export async function requestListingApproval(_previous: ApprovalFormState, data: FormData): Promise<ApprovalFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const listingId = String(data.get("listingId") ?? "");
  let id: string;
  let taskId: string;
  let calendarHref: string | undefined;
  try {
    const { user } = await requireSession();
    const request = await createApprovalRepository(getDatabase()).request(user, workspaceId, listingId, {
      titleVersion: Number(data.get("titleVersion")),
      approverId: data.get("approverId"),
      dueDate: data.get("dueDate"),
      changeSummary: data.get("changeSummary"),
    });
    id = request.id;
    taskId = request.taskId;
    calendarHref = request.paidCampaign?.href ?? request.marketingEmail?.href ?? request.campaignEntry?.href;
  } catch (error) { return formError(error); }
  if (calendarHref) { revalidatePath(calendarHref.split("?")[0]); revalidatePath(`/workspaces/${workspaceId}/content-calendar`); revalidatePath(`/workspaces/${workspaceId}/email-audience`); revalidatePath(`/workspaces/${workspaceId}/paid-campaigns`); }
  refreshApproval(workspaceId, id, listingId, taskId);
  redirect(`/workspaces/${workspaceId}/approvals/${id}`);
}

export async function decideListingApproval(_previous: ApprovalFormState, data: FormData): Promise<ApprovalFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const id = String(data.get("requestId") ?? "");
  let listingId: string | null;
  let taskId: string;
  let calendarHref: string | undefined;
  let templateId: string | undefined;
  let pricingProfileId: string | undefined;
  let supplier: { optionId: string; sampleId: string } | undefined;
  try {
    const { user } = await requireSession();
    const request = await createApprovalRepository(getDatabase()).decide(user, workspaceId, id, {
      titleVersion: Number(data.get("titleVersion")), decision: data.get("decision"), reason: data.get("reason") ?? "",
      ...(data.has("personalisationRevision") ? { personalisationRevision: Number(data.get("personalisationRevision")) } : {}),
      ...(data.has("pricingRevision") ? { pricingRevision: Number(data.get("pricingRevision")) } : {}),
      ...(data.has("supplierRevision") ? { supplierRevision: Number(data.get("supplierRevision")) } : {}),
    });
    listingId = request.listingId;
    taskId = request.taskId;
    calendarHref = request.paidCampaign?.href ?? request.marketingEmail?.href ?? request.campaignEntry?.href;
    templateId = request.personalisation?.templateId;
    pricingProfileId = request.pricing?.profileId;
    supplier = request.supplier ?? undefined;
  } catch (error) { return formError(error); }
  if (calendarHref) { revalidatePath(calendarHref.split("?")[0]); revalidatePath(`/workspaces/${workspaceId}/content-calendar`); revalidatePath(`/workspaces/${workspaceId}/email-audience`); revalidatePath(`/workspaces/${workspaceId}/paid-campaigns`); }
  refreshApproval(workspaceId, id, listingId, taskId, templateId, supplier, pricingProfileId);
  return { success: "Your decision has been recorded for this version." };
}

export async function authoriseRequestApprover(_previous: ApprovalFormState, data: FormData): Promise<ApprovalFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const id = String(data.get("requestId") ?? "");
  let listingId: string | null;
  let taskId: string;
  let calendarHref: string | undefined;
  try {
    const { user } = await requireSession();
    const request = await createApprovalRepository(getDatabase()).authorizeApprover(user, workspaceId, id, { approverId: data.get("approverId") });
    listingId = request.listingId;
    taskId = request.taskId;
    calendarHref = request.paidCampaign?.href ?? request.marketingEmail?.href ?? request.campaignEntry?.href;
  } catch (error) { return formError(error); }
  if (calendarHref) { revalidatePath(calendarHref.split("?")[0]); revalidatePath(`/workspaces/${workspaceId}/content-calendar`); revalidatePath(`/workspaces/${workspaceId}/email-audience`); revalidatePath(`/workspaces/${workspaceId}/paid-campaigns`); }
  refreshApproval(workspaceId, id, listingId, taskId);
  return { success: "The approver is authorised for this request only." };
}
