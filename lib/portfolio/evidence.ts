import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { pilotHash, type PilotJourneyRecord, type PilotStage } from "@/lib/pilot-runs/policy";
import { pilotParcelFingerprint } from "@/lib/pilot-runs/origin";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import { PORTFOLIO_CHANNEL_LABELS, PORTFOLIO_CHANNELS, PORTFOLIO_CLAIMS, PORTFOLIO_SERVICES, type PortfolioEvidence, type PortfolioEvidenceInput, type PortfolioService } from "./policy";

export type PortfolioPilotFacts = {
  runId: string; pilotId: string; shopId: string; channel: "etsy"; mode: "live" | "rehearsal";
  completionId: string | null; completionFingerprint: string | null; completionValid: boolean;
  signoffId: string | null; signoffFingerprint: string | null; signoffValid: boolean;
  criticalBlockers: number; serviceChecks: Record<PortfolioService, boolean>; sourceFingerprint: string;
};
type Snapshot = { schemaVersion?: number; run?: { id?: string; mode?: string }; blockers?: unknown[]; journeys?: PilotJourneyRecord[]; criticalDefects?: unknown[]; observations?: unknown[]; [key: string]: unknown };
const liveCopy: Partial<Record<PortfolioService, string>> = {
  shops: "Etsy shop preparation and buyer checks were demonstrated in a confirmed live pilot. Scope for a new shop is agreed individually.",
  listings: "Listing preparation and publication on Etsy were demonstrated in a confirmed live pilot. Channel access and publishing scope are agreed per shop.",
  operations: "Order, production and dispatch coordination on Etsy were demonstrated in a confirmed live pilot. Fulfilment responsibilities are agreed per shop.",
  design: "Approved production-file preparation was demonstrated in a confirmed live Etsy pilot. This does not claim artwork authorship; new design scope is agreed individually.",
};
export function assessPortfolioEvidence(input: PortfolioEvidenceInput, facts: PortfolioPilotFacts | null = null): PortfolioEvidence {
  if (!(PORTFOLIO_SERVICES as readonly unknown[]).includes(input.service) || !(PORTFOLIO_CHANNELS as readonly unknown[]).includes(input.channel) || !(PORTFOLIO_CLAIMS as readonly unknown[]).includes(input.claim)) throw new WorkspaceAccessError(400, "Choose a supported service, channel and evidence claim.");
  const reference = input.reference?.trim() || null, pilotRunId = input.pilotRunId || null, blockers: string[] = [], channel = PORTFOLIO_CHANNEL_LABELS[input.channel];
  if (reference && (reference.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(reference))) throw new WorkspaceAccessError(400, "Use a non-sensitive evidence reference of at most 4,000 characters.");
  if (pilotRunId && (!facts || facts.runId !== pilotRunId)) blockers.push("Choose a pilot run in this exact workspace.");
  if (facts && (input.channel !== facts.channel || facts.runId !== pilotRunId)) blockers.push("This Etsy pilot cannot establish evidence for a different channel.");
  if (input.claim === "live") {
    if (!pilotRunId || !facts) blockers.push("A confirmed live pilot is required for a live availability claim.");
    if (facts && (facts.mode !== "live" || !facts.completionValid || !facts.signoffValid)) blockers.push("A rehearsal, run label or incomplete sign-off cannot establish a confirmed live pilot.");
    if (input.channel !== "etsy" || !liveCopy[input.service]) blockers.push("The recorded pilot does not establish live evidence for this specific service and channel.");
    if (facts && !facts.serviceChecks[input.service]) blockers.push("The required service stages do not have matching confirmed evidence and trusted live origins.");
    if (facts?.criticalBlockers) blockers.push("An unresolved critical pilot defect blocks this live service claim until the recorded recovery is confirmed.");
  } else if (input.claim === "rehearsal") {
    if (pilotRunId && facts && (facts.mode !== "rehearsal" || !facts.completionValid)) blockers.push("Choose a completed rehearsal, or record a separate non-sensitive rehearsal reference.");
    if (!pilotRunId && !reference) blockers.push("Record what the reviewed rehearsal demonstrated and its internal reference.");
  }
  const availabilityCopy = input.claim === "live" && liveCopy[input.service] ? liveCopy[input.service]! : input.claim === "rehearsal" ? `A reviewed rehearsal example for ${channel}. This does not establish live service availability on ${channel}.` : `An approved portfolio example for ${channel}. Live availability for this service and channel is agreed separately.`;
  const binding = { service: input.service, channel: input.channel, claim: input.claim, pilotRunId, reference, facts: facts ? { runId: facts.runId, pilotId: facts.pilotId, completionId: facts.completionId, completionFingerprint: facts.completionFingerprint, signoffId: facts.signoffId, signoffFingerprint: facts.signoffFingerprint, sourceFingerprint: facts.sourceFingerprint, criticalBlockers: facts.criticalBlockers } : null };
  return { service: input.service, channel: input.channel, claim: input.claim, pilotRunId, reference, fingerprint: pilotHash(binding), availabilityCopy, blockers: [...new Set(blockers)], origin: input.claim === "live" && facts?.mode === "live" ? "live" : input.claim === "rehearsal" ? "rehearsal" : "none", href: facts ? `/workspaces/WORKSPACE/launch-checklists/${facts.pilotId}/runs/${facts.runId}` : null };
}
function snapshot(value: unknown): Snapshot | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Snapshot : null; }
function confirmed(stages: PilotStage[], key: string) { return stages.some((stage) => stage.key === key && stage.status === "confirmed" && Boolean(stage.reference) && Boolean(stage.checksum)); }
/** Marketing records an earlier demonstrated pilot, not a new production
 * release. Its immutable completion and owner sign-off are verified here, as
 * are the exact trusted origin seals supporting the selected service stages.
 * Requests cannot turn injected-provider rehearsal seals into live evidence. */
export async function portfolioPilotFacts(tx: Prisma.TransactionClient, access: WorkspaceAccess, runId: string): Promise<PortfolioPilotFacts | null> {
  const run = await tx.pilotRun.findFirst({ where: { id: runId, workspaceId: access.id }, include: { pilot: { select: { shopId: true, entries: true } }, completions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } } });
  if (!run || !["live", "rehearsal"].includes(run.mode)) return null;
  const completion = run.completions.find((row) => { const saved = snapshot(row.snapshot); return saved?.schemaVersion === 1 && saved.run?.id === run.id && saved.run.mode === run.mode && Array.isArray(saved.journeys) && saved.journeys.length === 2 && ["standard", "personalised"].every((kind) => saved.journeys!.some((journey) => journey.kind === kind && journey.ready && !journey.blockers.length)) && Array.isArray(saved.blockers) && !saved.blockers.length && pilotHash(row.snapshot) === row.fingerprint; });
  const saved = completion ? snapshot(completion.snapshot) : null, journeys = saved?.journeys ?? [];
  const signoffs = await tx.launchSignoff.findMany({ where: { workspaceId: access.id, pilotId: run.pilotId }, include: { approval: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const signoff = signoffs.find((row) => { const content = snapshot(row.snapshot), binding = content?.pilotJourneys as { runId?: string; fingerprint?: string } | undefined, approval = row.approval, approved = snapshot(approval.subjectSnapshot), context = approved?.launchContext as { fingerprint?: string } | undefined; return Boolean(completion && binding?.runId === run.id && binding.fingerprint === completion.fingerprint && content?.pilot && (content.pilot as { shopId?: string }).shopId === run.pilot.shopId && pilotHash(row.snapshot) === row.fingerprint && approval.workspaceId === access.id && approval.subjectKind === "launch_signoff" && approval.status === "approved" && approval.decisionActorId === access.ownerId && row.actorId === access.ownerId && approval.decisionAt?.getTime() === row.createdAt.getTime() && context?.fingerprint === row.fingerprint && approved && pilotHash(Object.fromEntries(Object.entries(approved).filter(([key]) => key !== "launchContext"))) === row.fingerprint); });
  const criticalBlockers = await tx.launchDefect.count({ where: { workspaceId: access.id, pilot: { shopId: run.pilot.shopId }, severity: "critical", status: { not: "resolved" } } });
  const origins = await tx.pilotEvidenceOrigin.findMany({ where: { workspaceId: access.id, shopId: run.pilot.shopId, origin: run.mode, recordedAt: { lte: completion?.createdAt ?? run.createdAt } }, orderBy: { id: "asc" } });
  const usedOrigins: { id: string; fingerprint: string }[] = [];
  function seal(kind: string, id: string | null, fingerprint: string | null) { const row = origins.find((origin) => origin.subjectKind === kind && origin.subjectId === id && origin.fingerprint === fingerprint && origin.sourceVersion === fingerprint); if (row) usedOrigins.push({ id: row.id, fingerprint: row.fingerprint }); return Boolean(row); }
  const listingChecks: boolean[] = [], designChecks: boolean[] = [], operationsChecks: boolean[] = [];
  for (const journey of journeys) {
    const stages = journey.stages, listing = stages.find((stage) => stage.key === "listing"), receipt = stages.find((stage) => stage.key === "receipt"), supplier = stages.find((stage) => stage.key === "supplier"), expectedOrigin = run.mode;
    const listingValid = confirmed(stages, "listing") && listing?.origin === expectedOrigin && seal("etsy_publication", journey.publicationJobId, listing.checksum);
    listingChecks.push(listingValid);
    const artwork = stages.find((stage) => stage.key === "artwork"), production = stages.find((stage) => stage.key === "production_file");
    const source = artwork?.reference ? await tx.artworkVersion.findFirst({ where: { id: artwork.reference, workspaceId: access.id, sha256: artwork.checksum ?? "" }, select: { id: true } }) : null;
    const file = production?.reference ? await tx.artworkRender.findFirst({ where: { id: production.reference, workspaceId: access.id, status: "completed", outputSha256: production.checksum ?? "" }, select: { id: true } }) : null;
    designChecks.push(listingValid && confirmed(stages, "artwork") && confirmed(stages, "production_file") && Boolean(source && file));
    const supplierSeal = supplier?.checksum ? origins.find((origin) => origin.subjectKind === "supplier_submission" && origin.fingerprint === supplier.checksum && origin.sourceVersion === supplier.checksum && origin.externalReference === supplier.reference) : null;
    if (supplierSeal) usedOrigins.push({ id: supplierSeal.id, fingerprint: supplierSeal.fingerprint });
    const dispatches = stages.filter((stage) => stage.key.startsWith("dispatch_")); let allDispatches = dispatches.length > 0;
    for (const dispatch of dispatches) {
      const parcelId = dispatch.key.slice("dispatch_".length), parcel = await tx.supplierParcel.findFirst({ where: { id: parcelId, workspaceId: access.id, scopeHash: dispatch.checksum ?? "" }, include: { dispatch: true } });
      const valid = dispatch.status === "confirmed" && dispatch.origin === expectedOrigin && parcel && parcel.dispatch?.status === "confirmed" && parcel.dispatch.etsyShipmentId === dispatch.reference && parcel.dispatchedAt && seal("supplier_dispatch", parcel.id, pilotParcelFingerprint(parcel)) && seal("etsy_dispatch", parcel.dispatch.id, parcel.dispatch.fingerprint);
      if (!valid) allDispatches = false;
    }
    operationsChecks.push(Boolean(listingValid && confirmed(stages, "receipt") && receipt?.origin === expectedOrigin && seal("etsy_line", journey.lineId, receipt.checksum) && confirmed(stages, "supplier") && supplier?.origin === expectedOrigin && supplierSeal && allDispatches && ["supplier_production", "supplier_postage", "marketplace_fee"].every((category) => confirmed(stages, `cost_${category}`))));
  }
  const signoffSnapshot = signoff ? snapshot(signoff.snapshot) : null, inspections = (signoffSnapshot?.inspections ?? []) as { listingId?: string; data?: { device?: string; outcome?: string; hero?: string; price?: string; variants?: string } }[];
  const shops = journeys.length === 2 && listingChecks.every(Boolean) && journeys.every((journey) => ["desktop", "mobile"].every((device) => inspections.some((inspection) => inspection.listingId === journey.listingId && inspection.data?.device === device && inspection.data.outcome === "passed" && inspection.data.hero === "correct" && inspection.data.price === "correct" && inspection.data.variants === "correct")));
  const serviceChecks = { plan: false, design: journeys.length === 2 && designChecks.every(Boolean), shops, listings: journeys.length === 2 && listingChecks.every(Boolean), promotion: false, operations: journeys.length === 2 && operationsChecks.every(Boolean) };
  return { runId: run.id, pilotId: run.pilotId, shopId: run.pilot.shopId, channel: "etsy", mode: run.mode as "live" | "rehearsal", completionId: completion?.id ?? null, completionFingerprint: completion?.fingerprint ?? null, completionValid: Boolean(completion), signoffId: signoff?.id ?? null, signoffFingerprint: signoff?.fingerprint ?? null, signoffValid: Boolean(signoff), criticalBlockers, serviceChecks, sourceFingerprint: pilotHash({ completion: completion?.fingerprint ?? null, signoff: signoff?.fingerprint ?? null, serviceChecks, usedOrigins: [...new Map(usedOrigins.map((row) => [row.id, row])).values()], criticalBlockers }) };
}
export async function inspectPortfolioEvidence(tx: Prisma.TransactionClient, access: WorkspaceAccess, input: PortfolioEvidenceInput): Promise<PortfolioEvidence> {
  const facts = input.pilotRunId ? await portfolioPilotFacts(tx, access, input.pilotRunId) : null, result = assessPortfolioEvidence(input, facts);
  if (facts) result.href = `/workspaces/${access.id}/launch-checklists/${facts.pilotId}/runs/${facts.runId}`;
  return result;
}
