import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { sentSupplierSnapshot } from "@/lib/supplier-orders/cancellations";

/** No request body, run label or saved connection status can issue this authority.
 * Only an actual provider factory can register its in-memory server session. */
export type PilotEvidenceOrigin = "rehearsal" | "live" | "unknown";
export type PilotEvidenceKind = "etsy_publication" | "etsy_receipt" | "etsy_line" | "supplier_submission" | "supplier_tracking" | "supplier_dispatch" | "etsy_dispatch" | "transaction";
type Provider = "etsy" | "printshrimp";
type Authority = Readonly<{ provider: Provider; origin: "rehearsal" | "live"; externalShopId: string | null }>;
const authorities = new WeakMap<object, Authority>();
const sessions = new WeakMap<object, Authority>();
export type PilotProviderAuthority = object;

/** Factory-only instrumentation. An injected transport is always a rehearsal,
 * even in a live-enabled production deployment. Enabling collection itself
 * grants no provider scopes, shop permission, spend or pilot-route approval. */
export function registerPilotProviderSession<T extends object>(session: T, input: { provider: Provider; injectedTransport: boolean; externalShopId?: string }): T {
  const authority: Authority = Object.freeze({ provider: input.provider, externalShopId: input.externalShopId ?? null, origin: !input.injectedTransport && process.env.NODE_ENV === "production" && process.env.PILOT_LIVE_EVIDENCE_ENABLED === "true" ? "live" : "rehearsal" });
  authorities.set(authority, authority);
  sessions.set(session, authority);
  return session;
}

export function pilotProviderAuthority(session: object, provider: Provider): PilotProviderAuthority | undefined {
  const authority = sessions.get(session);
  return authority?.provider === provider ? authority : undefined;
}
export function inheritPilotProviderSession<T extends object>(wrapper: T, session: object): T { const authority = sessions.get(session); if (authority) sessions.set(wrapper, authority); return wrapper; }

export type PilotOriginBinding = {
  workspaceId: string;
  shopId: string;
  subjectKind: PilotEvidenceKind;
  subjectId: string;
  sourceVersion?: string;
  fingerprint: string;
  externalShopId?: string | null;
  externalReference?: string | null;
};
const safeId = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/u;
async function available(tx: Prisma.TransactionClient) { const rows = await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.pilot_evidence_origins') IS NOT NULL AS available`; return rows[0]?.available === true; }
function binding(value: PilotOriginBinding) {
  if (![value.workspaceId, value.shopId, value.subjectId, value.sourceVersion ?? value.fingerprint].every((entry) => safeId.test(entry)) || !/^[a-f0-9]{64}$/u.test(value.fingerprint) || [value.externalShopId, value.externalReference].some((entry) => entry != null && !safeId.test(entry))) throw new Error("Pilot evidence requires safe scoped identifiers and an exact content fingerprint.");
  return { ...value, sourceVersion: value.sourceVersion ?? value.fingerprint, externalShopId: value.externalShopId ?? null, externalReference: value.externalReference ?? null };
}

/** Call inside the source workflow's existing locked transaction, only after its
 * verified outcome has been retained. Replay never upgrades or rewrites a seal.
 * Missing/injected session authority produces rehearsal evidence, never live. */
export async function recordPilotOrigin(tx: Prisma.TransactionClient, value: PilotOriginBinding & { source: string; at: Date }, capability?: PilotProviderAuthority) {
  const input = binding(value), authority = capability ? authorities.get(capability) : undefined;
  if (!safeId.test(value.source) || !Number.isFinite(value.at.getTime())) throw new Error("Use a safe evidence source and server timestamp.");
  const provider = value.source.startsWith("etsy_") ? "etsy" : value.source.startsWith("printshrimp_") ? "printshrimp" : null;
  const trusted = authority && authority.provider === provider && (!authority.externalShopId || authority.externalShopId === input.externalShopId);
  const origin = trusted ? authority.origin : "rehearsal";
  if (!await available(tx)) return null; // Rolling deployment: old rows stay unverified.
  await tx.pilotEvidenceOrigin.createMany({ data: [{ workspaceId: input.workspaceId, shopId: input.shopId, subjectKind: input.subjectKind, subjectId: input.subjectId, sourceVersion: input.sourceVersion, fingerprint: input.fingerprint, origin, source: value.source, externalShopId: input.externalShopId, externalReference: input.externalReference, recordedAt: value.at }], skipDuplicates: true });
  const retained = await tx.pilotEvidenceOrigin.findUniqueOrThrow({ where: { workspaceId_subjectKind_subjectId_sourceVersion: { workspaceId: input.workspaceId, subjectKind: input.subjectKind, subjectId: input.subjectId, sourceVersion: input.sourceVersion } } });
  if (retained.shopId !== input.shopId || retained.fingerprint !== input.fingerprint || retained.externalShopId !== input.externalShopId || retained.externalReference !== input.externalReference || retained.source !== value.source) throw new Error("This pilot evidence version is already bound to different source identifiers.");
  return retained;
}

/** Access and current workflow eligibility are checked by the caller. This
 * helper proves origin only; a seal cannot itself approve a route or spend. */
export async function requirePilotOrigin(tx: Prisma.TransactionClient, value: PilotOriginBinding, mode: "rehearsal" | "live"): Promise<{ valid: boolean; origin: PilotEvidenceOrigin; reason: string | null }> {
  if (!await available(tx)) return { valid: false, origin: "unknown", reason: "The pilot evidence migration has not been applied." };
  const input = binding(value), row = await tx.pilotEvidenceOrigin.findUnique({ where: { workspaceId_subjectKind_subjectId_sourceVersion: { workspaceId: input.workspaceId, subjectKind: input.subjectKind, subjectId: input.subjectId, sourceVersion: input.sourceVersion } } });
  if (!row || row.shopId !== input.shopId || row.fingerprint !== input.fingerprint || value.externalShopId !== undefined && row.externalShopId !== input.externalShopId || value.externalReference !== undefined && row.externalReference !== input.externalReference) return { valid: false, origin: "unknown", reason: "This exact source version has no matching trusted workflow-origin record." };
  const origin = row.origin === "live" || row.origin === "rehearsal" ? row.origin : "unknown";
  if (origin !== mode) return { valid: false, origin, reason: mode === "live" ? "Live sign-off requires confirmed live provider evidence; fixture, manual or unverified records cannot be promoted by changing the run label." : "Rehearsal evidence must come from the fixture workflow rather than live operations." };
  return { valid: true, origin, reason: null };
}

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function pilotParcelFingerprint(parcel: { id: string; revision: number; scopeHash: string; carrier: string; trackingNumber: string; dispatchedAt: Date | null }) { return hash({ id: parcel.id, revision: parcel.revision, scopeHash: parcel.scopeHash, carrier: parcel.carrier, trackingNumber: parcel.trackingNumber, dispatchedAt: parcel.dispatchedAt?.toISOString() ?? null }); }
function trackingFingerprint(state: { intentId: string; stage: string; carrier: string | null; trackingNumber: string | null }, supplierOrderId: string) { return hash({ intentId: state.intentId, supplierOrderId, stage: state.stage, carrier: state.carrier, trackingNumber: state.trackingNumber }); }

/** The documented supplier read has order-level tracking only. A manual parcel
 * label is insufficient: only one matching parcel covering every sent physical
 * quantity can inherit that observation. Split/ambiguous parcels stay unverified. */
export async function recordPilotParcelOrigin(tx: Prisma.TransactionClient, workspaceId: string, parcelId: string, at: Date) {
  if (!await available(tx)) return;
  const parcel = await tx.supplierParcel.findFirst({ where: { id: parcelId, workspaceId }, include: { state: { include: { intent: true } } } });
  if (!parcel || !["dispatched", "delivered"].includes(parcel.stage) || !parcel.dispatchedAt) return;
  const state = parcel.state, intent = state.intent;
  if (state.stage !== "dispatched" || state.lastError || !intent.supplierOrderId || state.carrier !== parcel.carrier || state.trackingNumber !== parcel.trackingNumber) return;
  const snapshot = await sentSupplierSnapshot(tx, intent), expected = snapshot.lines.map((line) => ({ lineId: line.lineId, quantity: line.quantity })).sort((a, b) => a.lineId.localeCompare(b.lineId)), scope = parcel.scope as { lineId: string; quantity: number }[];
  if (hash(expected) !== hash([...scope].sort((a, b) => a.lineId.localeCompare(b.lineId)))) return;
  const fingerprint = trackingFingerprint(state, intent.supplierOrderId), parent = await tx.pilotEvidenceOrigin.findUnique({ where: { workspaceId_subjectKind_subjectId_sourceVersion: { workspaceId, subjectKind: "supplier_tracking", subjectId: state.id, sourceVersion: fingerprint } } });
  if (!parent || !["live", "rehearsal"].includes(parent.origin) || parent.shopId !== intent.shopId || parent.fingerprint !== fingerprint || parent.externalReference !== intent.supplierOrderId || parent.source !== "printshrimp_api") return;
  const authority: Authority = Object.freeze({ provider: "printshrimp", origin: parent.origin === "live" ? "live" : "rehearsal", externalShopId: null }); authorities.set(authority, authority);
  await recordPilotOrigin(tx, { workspaceId, shopId: intent.shopId, subjectKind: "supplier_dispatch", subjectId: parcel.id, fingerprint: pilotParcelFingerprint(parcel), source: "printshrimp_api", externalReference: intent.supplierOrderId, at }, authority);
}

export async function recordPilotTrackingOrigin(tx: Prisma.TransactionClient, workspaceId: string, stateId: string, at: Date, authority?: PilotProviderAuthority) {
  if (!await available(tx)) return;
  const state = await tx.supplierTrackingState.findFirst({ where: { id: stateId, workspaceId }, include: { intent: true, parcels: true } });
  if (!state || state.stage !== "dispatched" || state.lastError || !state.intent.supplierOrderId || !state.carrier || !state.trackingNumber) return;
  await recordPilotOrigin(tx, { workspaceId, shopId: state.intent.shopId, subjectKind: "supplier_tracking", subjectId: state.id, fingerprint: trackingFingerprint(state, state.intent.supplierOrderId), source: "printshrimp_api", externalReference: state.intent.supplierOrderId, at }, authority);
  for (const parcel of state.parcels) await recordPilotParcelOrigin(tx, workspaceId, parcel.id, at);
}
