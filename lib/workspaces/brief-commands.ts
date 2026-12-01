import "server-only";

import type { WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getBriefService } from "@/lib/workspaces/brief-runtime";
import { BRIEF_CONTENT_FIELDS } from "@/lib/workspaces/brief-policy";

export type BriefCommand = "save" | "range" | "finding" | "check" | "issue" | "update-issue" | "link-task" | "submit" | "authorize" | "decide";
const fields: Record<BriefCommand, readonly string[]> = {
  save: ["editRevision", "title", "content"],
  range: ["editRevision", "id", "title", "description", "launchPriority", "formats", "variants", "rationale", "salesChannels", "deliveryCountries", "listingId"],
  finding: ["editRevision", "id", "type", "basis", "statement", "source", "url"],
  check: ["editRevision", "kind", "value", "result", "source", "url"],
  issue: ["requestKey", "rangeItemId", "kind", "title", "assigneeId", "nextAction", "expectedEvidence"],
  "update-issue": ["issueId", "version", "assigneeId", "status", "nextAction", "evidence"],
  "link-task": ["issueId"],
  submit: ["editRevision", "reviewerId", "scope", "changeSummary"],
  authorize: ["version", "reviewerId"],
  decide: ["version", "decision", "comments"],
};
export function briefCommand(value: unknown): BriefCommand {
  if (typeof value !== "string" || !Object.hasOwn(fields, value)) throw new WorkspaceAccessError(400, "Choose a supported brief action.");
  return value as BriefCommand;
}
export function briefFormCommand(form: FormData) {
  const action = briefCommand(form.get("action"));
  const payload: Record<string, unknown> = { action };
  const nullable = new Set(["id", "description", "formats", "variants", "rationale", "salesChannels", "deliveryCountries", "listingId", "source", "url", "rangeItemId"]);
  for (const field of fields[action]) {
    if (field === "content") {
      payload.content = Object.fromEntries(BRIEF_CONTENT_FIELDS.map((name) => [name, form.get(name) || null]));
    } else {
      const value = form.get(field);
      payload[field] = field === "editRevision" || field === "version" ? Number(value)
        : field === "launchPriority" ? value === null || value === "" ? null : Number(value)
          : nullable.has(field) ? value || null : value;
    }
  }
  return payload;
}
export async function executeBriefCommand(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new WorkspaceAccessError(400, "Provide a brief action.");
  const object = input as Record<string, unknown>;
  const action = briefCommand(object.action);
  if (Object.keys(object).some((key) => key !== "action" && !fields[action].includes(key))) throw new WorkspaceAccessError(400, "Provide only the fields for this brief action.");
  const payload = Object.fromEntries(fields[action].filter((key) => Object.hasOwn(object, key) && key !== "issueId").map((key) => [key, object[key]]));
  const service = getBriefService();
  switch (action) {
    case "save": return service.saveDraft(actor, workspaceId, briefId, payload);
    case "range": return service.saveRangeItem(actor, workspaceId, briefId, payload);
    case "finding": return service.saveFinding(actor, workspaceId, briefId, payload);
    case "check": return service.recordNameCheck(actor, workspaceId, briefId, payload);
    case "issue": return service.createIssue(actor, workspaceId, briefId, payload);
    case "update-issue": return service.updateIssue(actor, workspaceId, briefId, String(object.issueId ?? ""), payload);
    case "link-task": return service.linkIssueTask(actor, workspaceId, briefId, String(object.issueId ?? ""));
    case "submit": return service.submit(actor, workspaceId, briefId, payload);
    case "authorize": return service.authorizeReviewer(actor, workspaceId, briefId, payload);
    case "decide": return service.decide(actor, workspaceId, briefId, payload);
  }
}
