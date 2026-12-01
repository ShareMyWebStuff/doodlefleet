import "server-only";

import type { WorkspaceActor } from "@/lib/workspaces/access";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export type EnquiryCommand = "assign" | "start" | "note" | "proposal" | "send-proposal" | "acceptance" | "close" | "convert" | "resend";

const fields: Record<EnquiryCommand, readonly string[]> = {
  assign: ["version", "assigneeId"],
  start: ["version"],
  note: ["version", "body"],
  proposal: ["version", "summary", "merchantOwnerName", "merchantOwnerEmail"],
  "send-proposal": ["version"],
  acceptance: ["version", "evidence"],
  close: ["version", "reason"],
  convert: [],
  resend: [],
};

export function enquiryCommand(value: unknown): EnquiryCommand {
  if (typeof value !== "string" || !Object.hasOwn(fields, value)) throw new ServiceDeskError(400, "Choose a supported enquiry action.");
  return value as EnquiryCommand;
}

export function enquiryFormCommand(data: FormData) {
  const action = enquiryCommand(data.get("action"));
  const input: Record<string, unknown> = { action };
  for (const field of fields[action]) {
    const value = data.get(field);
    input[field] = field === "version" ? Number(value) : field === "assigneeId" ? value || null : value;
  }
  return input;
}

export async function executeEnquiryCommand(actor: WorkspaceActor, enquiryId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ServiceDeskError(400, "Provide an enquiry action.");
  const object = input as Record<string, unknown>;
  const action = enquiryCommand(object.action);
  if (Object.keys(object).some((key) => key !== "action" && !fields[action].includes(key))) throw new ServiceDeskError(400, "Provide only fields for this enquiry action.");
  const service = getServiceDeskService();
  const payload = Object.fromEntries(fields[action].map((field) => [field, object[field]]));
  switch (action) {
    case "assign": return service.assign(actor, enquiryId, payload);
    case "start": return service.startQualification(actor, enquiryId, payload);
    case "note": return service.addNote(actor, enquiryId, payload);
    case "proposal": return service.prepareProposal(actor, enquiryId, payload);
    case "send-proposal": return service.sendProposal(actor, enquiryId, payload);
    case "acceptance": return service.recordAcceptance(actor, enquiryId, payload);
    case "close": return service.close(actor, enquiryId, payload);
    case "convert": return service.convert(actor, enquiryId);
    case "resend": return service.resendInvitation(actor, enquiryId);
  }
}
