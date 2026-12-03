import type { WorkspaceAccess } from "@/lib/workspaces/access";
export type ActivityOutcome = "requested" | "confirmed" | "failed" | "unknown" | "held";
export type ActivityEvent = { key:string; id:string; source:string; actorId:string; actorName:string; workspaceId:string; subjectType:string; subjectId:string; version:string|null; action:string; outcome:ActivityOutcome; createdAt:Date; href:string|null };
export type ActivityGrant = { id:string; userId:string; userName:string; expiresAt:Date; revokedAt:Date|null; active:boolean; grantedByName:string };
export type ActivityFilters = { subjectType:string; outcome:string; page:number };
export type ActivityList = { access:WorkspaceAccess; filters:ActivityFilters; events:ActivityEvent[]; total:number; pageSize:number; people:{id:string;name:string}[]; grants:ActivityGrant[] };
