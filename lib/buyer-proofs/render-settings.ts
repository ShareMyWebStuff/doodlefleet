import "server-only";

import { createHash } from "node:crypto";
import { artworkFields, artworkUuid } from "@/lib/artwork/policy";
import { PERSONALISATION_RENDERER_VERSION } from "@/lib/personalisation/renderer";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const BUYER_PROOF_RENDERER_VERSION = `buyer-proof-v1-${createHash("sha256").update(PERSONALISATION_RENDERER_VERSION).digest("hex").slice(0, 48)}`;
export const BUYER_PROOF_PRODUCTION_KIND = "buyer-proof-production";
export const BUYER_PROOF_PREVIEW_KIND = "buyer-proof-preview";
export type BuyerProofRenderSettings = { kind: typeof BUYER_PROOF_PRODUCTION_KIND; proofId: string; lineId: string } | { kind: typeof BUYER_PROOF_PREVIEW_KIND; proofId: string; lineId: string; productionRenderId: string };

export function isBuyerProofRender(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const kind = (value as Record<string, unknown>).kind;
  return kind === BUYER_PROOF_PRODUCTION_KIND || kind === BUYER_PROOF_PREVIEW_KIND;
}

export function normalizeBuyerProofRenderSettings(value: unknown): BuyerProofRenderSettings {
  const input = artworkFields(value, ["kind", "proofId", "lineId", "productionRenderId"]);
  const proofId = artworkUuid(input.proofId, "proof version"), lineId = artworkUuid(input.lineId, "order line");
  if (input.kind === BUYER_PROOF_PRODUCTION_KIND && input.productionRenderId === undefined) return { kind: BUYER_PROOF_PRODUCTION_KIND, proofId, lineId };
  if (input.kind === BUYER_PROOF_PREVIEW_KIND) return { kind: BUYER_PROOF_PREVIEW_KIND, proofId, lineId, productionRenderId: artworkUuid(input.productionRenderId, "production render") };
  throw new WorkspaceAccessError(400, "Choose the immutable production file or its derived buyer preview.");
}
