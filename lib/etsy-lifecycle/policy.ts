import "server-only";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import type { EtsyPublishContext } from "@/lib/etsy/publish-provider";
import type { EtsyLifecycleAction, EtsyLifecycleSession, EtsyLifecycleSnapshot } from "@/lib/etsy/lifecycle-provider";

export type LifecyclePurpose = "read" | "state" | "delete";
export type LifecycleConnection = EtsyPublishContext & { grantedScopes: string[] };
export type LifecycleWithSession = <T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: EtsyPublishContext, purpose: LifecyclePurpose, work: (session: EtsyLifecycleSession) => Promise<T>, guard?: () => Promise<void>) => Promise<T>;
export type LifecycleConnectionCheck = (actor: WorkspaceActor, workspaceId: string, shopId: string, purpose: LifecyclePurpose) => Promise<LifecycleConnection>;
export type LifecycleJobRecord = {
  id: string; workspaceId: string; shopId: string; externalShopId: string; externalShopName: string; externalListingId: string;
  title: string; action: EtsyLifecycleAction; status: string; fingerprint: string; requesterName: string;
  before: EtsyLifecycleSnapshot; after: EtsyLifecycleSnapshot | null; lastError: string | null;
  createdAt: Date; confirmedAt: Date | null; canConfirm: boolean; canReconcile: boolean;
  history: { id: string; event: string; actorName: string; createdAt: Date; details: Record<string, unknown> }[];
};
export type LifecycleDetail = { jobs: LifecycleJobRecord[] };
export class EtsyLifecycleValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "EtsyLifecycleValidationError"; }
}
export function lifecycleFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new EtsyLifecycleValidationError("form", "Provide only the fields for this listing action.");
  return value as Record<string, unknown>;
}
export function lifecycleUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) throw new EtsyLifecycleValidationError(field, "Open the current listing action before confirming.");
  return value;
}
export function lifecycleExternalId(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/u.test(value) || BigInt(value) > 9_223_372_036_854_775_807n) throw new EtsyLifecycleValidationError("listingId", "Choose the exact Etsy listing.");
  return value;
}
export function lifecycleAction(value: unknown): EtsyLifecycleAction {
  if (value !== "activate" && value !== "deactivate" && value !== "delete") throw new EtsyLifecycleValidationError("action", "Choose an explicit Etsy listing action.");
  return value;
}
export function lifecyclePurpose(action: EtsyLifecycleAction): LifecyclePurpose { return action === "delete" ? "delete" : "state"; }
