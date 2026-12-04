import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { buildImpactGraph, impactAvailable } from "./data";
import type { ImpactInput } from "./policy";

/** Native actions retain their original source authority, then call this while
 * holding the workspace lock. A referenced source needs the reviewed workflow. */
export async function assertImpactReviewRequired(tx: Prisma.TransactionClient, workspaceId: string, input: ImpactInput) {
  if (!await impactAvailable(tx)) return;
  const graph = await buildImpactGraph(tx, workspaceId, input);
  const dependencies = graph.references.filter((reference) => !(reference.id === graph.source.id && (reference.kind === "product" || reference.kind === "variant")) && !(graph.source.kind === "variant" && reference.kind === "product" && reference.id === graph.source.parentId));
  if (dependencies.length) throw new WorkspaceAccessError(409, "This source has dependent work or retained history. Review its impact and confirm the exact affected records before changing it.");
}
