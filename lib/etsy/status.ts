import "server-only";
import { createHash } from "node:crypto";

export const etsyProofSelect = { status: true, verifiedShopId: true, lastSuccessfulCheck: true, appFingerprint: true, etsyUserId: true } as const;
export type ConnectionWithProof = { marketplace: string; status: string; etsyVerification?: { status: string; verifiedShopId: string | null; lastSuccessfulCheck: Date | null; appFingerprint: string | null; etsyUserId: string | null } | null };

// User-entered metadata, including historical 'connected' labels, is not a
// provider verification. Every seller-facing status uses the separate proof.
export function marketplaceConnectionStatus(row: ConnectionWithProof): string {
  if (row.marketplace.trim().toLowerCase() !== "etsy") return row.status;
  const proof = row.etsyVerification;
  if (proof?.status === "disconnected") return "disconnected";
  const clientId = process.env.ETSY_CLIENT_ID?.trim();
  if (proof?.verifiedShopId && clientId && proof.appFingerprint !== createHash("sha256").update(clientId).digest("hex")) return "reconnect_required";
  const level = process.env.ETSY_APP_ACCESS_LEVEL?.trim();
  if (proof?.verifiedShopId && clientId && (level === "personal" || level === "seller")) {
    const allowed = (process.env.ETSY_ALLOWED_ETSY_USER_IDS ?? "").split(/[\s,]+/u).filter(Boolean);
    if (!proof.etsyUserId || !allowed.includes(proof.etsyUserId)) return "reconnect_required";
  }
  if (proof?.status === "connected" && proof.verifiedShopId && proof.lastSuccessfulCheck) return "connected";
  if (proof?.status === "reconnect_required") return "reconnect_required";
  return "pending";
}
