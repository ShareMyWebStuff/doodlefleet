import type { WorkspaceAccess } from "@/lib/workspaces/access";

export type ServiceCoverTask = { id: string; title: string; assignee: { id: string; name: string } | null; dueDate: string | null; status: string; nextAction: string | null };
export type ServiceCoverProcedure = { id: string; procedureId: string; number: number; title: string };
export type ServiceCoverHandover = { tasks: ServiceCoverTask[]; procedures: ServiceCoverProcedure[]; note: string };
export type ServiceCoverRecord = {
  id: string; engagementId: string; workspaceId: string; workspaceName: string;
  operator: { id: string; name: string }; createdBy: { id: string; name: string };
  startsAt: string; endsAt: string; revokedAt: string | null;
  status: "scheduled" | "active" | "expired" | "revoked" | "source_unavailable";
  taskIds: string[]; procedureVersionIds: string[]; handover: ServiceCoverHandover;
  canRevoke: boolean; href: string;
};
export type ServiceCoverLeadGrantRecord = {
  id: string; engagementId: string; user: { id: string; name: string };
  taskIds: string[]; procedureVersionIds: string[]; expiresAt: string; revokedAt: string | null;
  grantedBy: { id: string; name: string }; createdAt: string;
};
export type ServiceCoverWorkspace = {
  workspace: { id: string; name: string; ownerId: string }; engagementId: string;
  role: "owner" | "lead" | "cover"; access: WorkspaceAccess | null;
  lead: { id: string; name: string } | null;
  canGrantLead: boolean; canCreate: boolean;
  leadGrants: ServiceCoverLeadGrantRecord[]; covers: ServiceCoverRecord[];
  tasks: ServiceCoverTask[]; procedures: ServiceCoverProcedure[];
};
export class ServiceCoverError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "ServiceCoverError"; }
}
export function coverIds(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > 200 || value.some(id => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/u.test(id))) throw new ServiceCoverError(400, `Choose valid ${label} from this merchant workspace.`);
  if (new Set(value).size !== value.length) throw new ServiceCoverError(400, `Choose each ${label} once.`);
  return [...value].sort();
}
export function coverStoredIds(value: unknown): string[] {
  try { return coverIds(value, "work records"); } catch { return []; }
}
export function coverInstant(value: unknown, label: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value)) throw new ServiceCoverError(400, `Record ${label} as a UTC date and time.`);
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()) || result.toISOString().slice(0, 19) !== value.slice(0, 19)) throw new ServiceCoverError(400, `Record a valid ${label}.`);
  return result;
}
