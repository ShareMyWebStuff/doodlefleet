import "server-only";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import { launchFields, launchHash, launchId, launchText, launchUuid } from "@/lib/launch-checklists/policy";
import { refundDivisor } from "@/lib/order-refunds/policy";

export const PILOT_JOURNEYS = ["standard", "personalised"] as const;
export const PILOT_SCENARIOS = ["paid_replay", "supplier_timeout", "proof_correction", "queued_cancellation"] as const;
export type PilotJourneyKind = typeof PILOT_JOURNEYS[number];
export type PilotScenario = typeof PILOT_SCENARIOS[number];
export type PilotRunMode = "rehearsal" | "live";
export class PilotRunValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "PilotRunValidationError"; }
}
export const pilotHash = launchHash;
export function pilotFields(value: unknown, allowed: readonly string[]) { try { return launchFields(value, allowed); } catch { throw new PilotRunValidationError("form", "Provide only supported pilot fields."); } }
export function pilotUuid(value: unknown, field: string) { try { return launchUuid(value, field); } catch { throw new PilotRunValidationError(field, `Choose a valid ${field}.`); } }
export function pilotId(value: unknown, field: string) { try { return launchId(value, field); } catch { throw new PilotRunValidationError(field, `Choose a valid ${field}.`); } }
export function pilotText(value: unknown, field: string, max = 2000) { try { return launchText(value, field, max); } catch { throw new PilotRunValidationError(field, `Record ${field} in at most ${max} characters.`); } }
/** Etsy represents amounts as decimal integer strings and an explicit divisor.
 * Spend checks use exact rational arithmetic, never binary floating point. */
export function pilotMoneyMinor(value: unknown, currency: string): number | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as { amount?: unknown; divisor?: unknown; currency?: unknown };
  if (input.currency !== currency || typeof input.amount !== "string" || !/^\d{1,30}$/u.test(input.amount) || typeof input.divisor !== "number" || !Number.isSafeInteger(input.divisor) || input.divisor < 1) return null;
  try { const numerator = BigInt(input.amount) * BigInt(refundDivisor(currency)), denominator = BigInt(input.divisor); if (numerator % denominator !== 0n) return null; const minor = numerator / denominator; return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null; } catch { return null; }
}
export type PilotBlocker = { code: string; message: string; href: string; ownerId: string; ownerName: string; nextAction: string; kind: PilotJourneyKind | null };
export type PilotStage = { key: string; title: string; status: "confirmed" | "missing" | "blocked"; source: string; reference: string | null; href: string; at: Date | null; elapsedMs: number | null; detail: string; checksum: string | null; origin: "rehearsal" | "live" | "unknown" | null };
export type PilotJourneyRecord = { id: string | null; kind: PilotJourneyKind; title: string; lineId: string | null; orderId: string | null; receiptId: string | null; sku: string | null; quantity: number | null; artworkId: string | null; artworkVersionId: string | null; publicationJobId: string | null; listingId: string | null; approvedListingRevision: number | null; stages: PilotStage[]; ready: boolean; blockers: PilotBlocker[] };
export type PilotObservationRecord = { id: string; scenario: PilotScenario; result: "passed" | "blocked"; orderId: string; lineId: string | null; priorVersionId: string | null; ownerId: string; ownerName: string; nextAction: string; actorName: string; createdAt: Date; observed: Record<string, unknown>; isCurrent: boolean };
export type PilotRunRecord = { id: string; number: number; mode: PilotRunMode; spendEvidenceId: string | null; actorName: string; createdAt: Date };
export type PilotRunCandidate = { lineId: string; orderId: string; receiptId: string; sku: string | null; title: string; listingId: string; purchaseAt: Date };
export type PilotRunList = { access: WorkspaceAccess; pilotId: string; shopId: string; shopName: string; runs: PilotRunRecord[]; candidates: PilotRunCandidate[]; spendAuthorizations: { id: string; route: string; amountMinor: number; currency: string; createdAt: Date }[] };
export type PilotRunDetail = {
  access: WorkspaceAccess; pilotId: string; shopId: string; shopName: string; run: PilotRunRecord;
  scenarioSourceRunId: string | null; scenarioSourceRunNumber: number | null;
  journeys: PilotJourneyRecord[]; observations: PilotObservationRecord[];
  blockers: PilotBlocker[]; fingerprint: string; ready: boolean;
  completions: { id: string; fingerprint: string; actorName: string; createdAt: Date; isCurrent: boolean }[];
  rehearsalCompleted: boolean; liveEvidenceReady: boolean; liveSignoffOutstanding: boolean;
  candidates: PilotRunCandidate[]; people: { id: string; name: string }[];
};
