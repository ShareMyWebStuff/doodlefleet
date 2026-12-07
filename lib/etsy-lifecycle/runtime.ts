import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { readEtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyLifecycleProvider } from "@/lib/etsy/lifecycle-provider";
import { createEtsyLifecycleService } from "@/lib/etsy-lifecycle/service";
import type { LifecycleWithSession } from "@/lib/etsy-lifecycle/policy";

const withSession: LifecycleWithSession = (actor, workspaceId, shopId, expected, purpose, work, guard) => getEtsyConnectionService().withLifecycleSession(actor, workspaceId, shopId, expected, purpose, (token, context, hooks) => createEtsyLifecycleProvider(readEtsyConfiguration()).session(token, context, hooks), work, guard);
export function getEtsyLifecycleService() {
  return createEtsyLifecycleService({ database: getDatabase(), withSession, checkConnection: (actor, workspaceId, shopId, purpose) => getEtsyConnectionService().assertLifecycleAllowed(actor, workspaceId, shopId, purpose) });
}
