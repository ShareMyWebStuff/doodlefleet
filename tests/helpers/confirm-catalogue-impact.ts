import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import type { ImpactInput } from "../../lib/catalogue-impact/policy";
import { createCatalogueImpactService } from "../../lib/catalogue-impact/service";

/** Existing workflow fixtures must use the same explicit lifecycle decision as
 * the UI, rather than bypassing the reviewed-source guard in production. */
export async function confirmFixtureCatalogueImpact(database: PrismaClient, actor: WorkspaceActor, workspaceId: string, input: ImpactInput, now?: () => Date) {
  const service = createCatalogueImpactService({ database, now });
  const prepared = await service.preview(actor, workspaceId, { ...input, requestKey: randomUUID() });
  return service.confirm(actor, workspaceId, prepared.preview.id, { fingerprint: prepared.preview.fingerprint, requestKey: randomUUID(), confirmed: true });
}
