import "server-only";

import type { WorkspaceActor } from "@/lib/workspaces/access";
import { ServicePlanError } from "@/lib/service-plans/access";
import { TERM_FIELDS } from "@/lib/service-plans/policy";
import { getServicePlanService } from "@/lib/service-plans/runtime";

export type PlanCommand = "save" | "submit" | "decide" | "change";
const commandFields: Record<PlanCommand, readonly string[]> = {
  save: ["baseVersion", "editRevision", "terms", "changeRequestId"],
  submit: ["version", "editRevision", "evidence"],
  decide: ["version", "decision", "evidence"],
  change: ["requestKey", "baseVersion", "proposedWork", "feeEffect", "allowanceEffect", "dateEffect"],
};
function command(value: unknown): PlanCommand {
  if (typeof value !== "string" || !Object.hasOwn(commandFields, value)) throw new ServicePlanError(400, "Choose a supported service plan action.");
  return value as PlanCommand;
}
export function planFormCommand(form: FormData) {
  const action = command(form.get("action"));
  const data: Record<string, unknown> = { action };
  for (const field of commandFields[action]) {
    const value = form.get(field);
    if (field === "terms") {
      data.terms = Object.fromEntries(TERM_FIELDS.map((name) => {
        const term = form.get(name);
        return [name, term === "" || term === null ? null : name === "listingAllowance" || name === "revisionAllowance" ? Number(term) : term];
      }));
    } else if (field === "version" || field === "editRevision" || field === "baseVersion") data[field] = value === null || value === "" ? null : Number(value);
    else data[field] = field === "changeRequestId" ? value || null : value;
  }
  return data;
}
export async function executePlanCommand(actor: WorkspaceActor, engagementId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ServicePlanError(400, "Provide a service plan action.");
  const object = input as Record<string, unknown>;
  const action = command(object.action);
  if (Object.keys(object).some((field) => field !== "action" && !commandFields[action].includes(field))) throw new ServicePlanError(400, "Provide only the fields for this plan action.");
  const payload = Object.fromEntries(commandFields[action].filter((field) => Object.hasOwn(object, field)).map((field) => [field, object[field]]));
  const service = getServicePlanService();
  switch (action) {
    case "save": return service.saveDraft(actor, engagementId, payload);
    case "submit": return service.submit(actor, engagementId, payload);
    case "decide": return service.decide(actor, engagementId, payload);
    case "change": return service.raiseChange(actor, engagementId, payload);
  }
}
