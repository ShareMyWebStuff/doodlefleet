import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { launchPilot } from "@/lib/launch-checklists/data";
import type { LaunchPilotEntry } from "@/lib/launch-checklists/policy";
import { PILOT_JOURNEYS, PILOT_SCENARIOS, PilotRunValidationError, pilotFields, pilotHash, pilotId, pilotText, pilotUuid, type PilotRunDetail, type PilotRunList } from "./policy";
import { pilotCompletionSnapshot, pilotJson, pilotRunCandidates, pilotRunDetail, pilotRunRecord, scenarioFacts, storedRun } from "./data";

export function createPilotRunService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new PilotRunValidationError("time", "A valid server timestamp is required."); return at; }
  return {
    list(actor: WorkspaceActor, workspaceId: string, pilotId: string): Promise<PilotRunList> {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const pilot = await launchPilot(tx, workspaceId, pilotId), rows = await tx.pilotRun.findMany({ where: { workspaceId, pilotId }, orderBy: { number: "desc" }, take: 200 });
        return { access, pilotId, shopId: pilot.shopId, shopName: pilot.shop.name, runs: rows.map(pilotRunRecord), candidates: await pilotRunCandidates(tx, workspaceId, pilot.shopId, pilot.entries as unknown as LaunchPilotEntry[]), spendAuthorizations: pilot.evidence.filter((row) => row.kind === "spend" && row.approval?.status === "approved").map((row) => { const body = row.data as { route: string; amountMinor: number; currency: string }; return { id: row.id, route: body.route, amountMinor: body.amountMinor, currency: body.currency, createdAt: row.createdAt }; }) };
      });
    },
    create(actor: WorkspaceActor, workspaceId: string, pilotId: string, value: unknown): Promise<PilotRunDetail> {
      const input = pilotFields(value, ["mode", "spendEvidenceId", "requestKey"]), requestKey = pilotUuid(input.requestKey, "requestKey");
      if (input.mode !== "rehearsal" && input.mode !== "live") throw new PilotRunValidationError("mode", "Choose Rehearsal or Live. The recorded mode cannot be changed.");
      const mode = input.mode, spendEvidenceId = input.spendEvidenceId ? pilotUuid(input.spendEvidenceId, "spendEvidenceId") : null, fingerprint = pilotHash({ pilotId, mode, spendEvidenceId });
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const pilot = await launchPilot(tx, workspaceId, pilotId), prior = await tx.pilotRun.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (prior) { if (prior.pilotId !== pilotId || prior.fingerprint !== fingerprint) throw new PilotRunValidationError("requestKey", "This retry belongs to another immutable pilot run.", 409); return pilotRunDetail(tx, access, pilotId, prior.id); }
        if (mode === "live" && !pilot.evidence.some((row) => row.id === spendEvidenceId && row.kind === "spend" && row.approval?.status === "approved" && row.approval.decisionActorId === access.ownerId)) throw new PilotRunValidationError("spendEvidenceId", "Choose this pilot's exact owner-approved test-order route and spending limit.");
        if (spendEvidenceId && !pilot.evidence.some((row) => row.id === spendEvidenceId && row.kind === "spend")) throw new PilotRunValidationError("spendEvidenceId", "Choose a spend authorization from this exact pilot.");
        const person = await getVerifiedWorkspaceActor(tx, actor), last = await tx.pilotRun.findFirst({ where: { workspaceId, pilotId }, select: { number: true }, orderBy: { number: "desc" } }), at = now();
        const row = await tx.pilotRun.create({ data: { workspaceId, pilotId, number: (last?.number ?? 0) + 1, mode, spendEvidenceId, fingerprint, requestKey, actorId: person.id, actorName: person.name, createdAt: at } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "pilot_run_created", subjectType: "pilot_run", subjectId: row.id, version: mode, outcome: "requested", requestKey, at });
        return pilotRunDetail(tx, access, pilotId, row.id);
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, pilotId: string, runId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", (tx, access) => pilotRunDetail(tx, access, pilotId, runId)); },
    bind(actor: WorkspaceActor, workspaceId: string, pilotId: string, runId: string, value: unknown): Promise<PilotRunDetail> {
      const input = pilotFields(value, ["kind", "lineId", "requestKey"]), requestKey = pilotUuid(input.requestKey, "requestKey"), lineId = pilotUuid(input.lineId, "lineId");
      if (!(PILOT_JOURNEYS as readonly unknown[]).includes(input.kind)) throw new PilotRunValidationError("kind", "Choose the standard or personalised print journey.");
      const kind = String(input.kind);
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const run = await storedRun(tx, workspaceId, pilotId, runId), prior = await tx.pilotJourney.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (prior && (prior.runId !== runId || prior.kind !== kind || prior.lineId !== lineId)) throw new PilotRunValidationError("requestKey", "This retry belongs to another exact journey binding.", 409);
        const existing = run.journeys.find((row) => row.kind === kind);
        if (existing) { if (existing.lineId !== lineId) throw new PilotRunValidationError("lineId", "This journey already retains an exact purchased line. Start a new run to review different evidence.", 409); return pilotRunDetail(tx, access, pilotId, runId); }
        if (run.journeys.some((row) => row.lineId === lineId)) throw new PilotRunValidationError("lineId", "Use a separate standard and personalised purchased line.");
        const line = await tx.etsyOrderTransaction.findFirst({ where: { id: lineId, workspaceId, isDigital: false, receipt: { shopId: run.pilot.shopId } }, include: { receipt: { select: { externalShopId: true } } } }), entry = (run.pilot.entries as unknown as LaunchPilotEntry[]).find((row) => row.listingId === line?.listingId && row.externalListingId === line?.externalListingId && row.externalShopId === line?.receipt.externalShopId);
        if (!line || !entry) throw new PilotRunValidationError("lineId", "Choose an imported physical line for this exact shop and fixed pilot publication.", 404);
        if (line.mappingStatus !== "matched" || !line.variantId || !line.artworkId) throw new PilotRunValidationError("lineId", "Match the purchased SKU and source artwork before binding this pilot journey. The exact master is resolved from the immutable released production file, never today's current artwork.");
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        const binding = await tx.pilotJourney.create({ data: { workspaceId, runId, kind, lineId, publicationJobId: entry.publicationJobId, actorId: person.id, actorName: person.name, requestKey, createdAt: at } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "pilot_journey_bound", subjectType: "pilot_journey", subjectId: binding.id, version: entry.publicationFingerprint, outcome: "confirmed", requestKey, at });
        return pilotRunDetail(tx, access, pilotId, runId);
      });
    },
    observe(actor: WorkspaceActor, workspaceId: string, pilotId: string, runId: string, value: unknown): Promise<PilotRunDetail> {
      const input = pilotFields(value, ["scenario", "orderId", "lineId", "priorVersionId", "ownerId", "nextAction", "requestKey"]), requestKey = pilotUuid(input.requestKey, "requestKey"), orderId = pilotIdValue(input.orderId, "orderId"), lineId = input.lineId ? pilotUuid(input.lineId, "lineId") : null, priorVersionId = input.priorVersionId ? pilotUuid(input.priorVersionId, "priorVersionId") : null;
      if (!(PILOT_SCENARIOS as readonly unknown[]).includes(input.scenario)) throw new PilotRunValidationError("scenario", "Choose one of the four required workflow failure scenarios.");
      const scenario = String(input.scenario), ownerId = input.ownerId ? pilotIdValue(input.ownerId, "ownerId") : actor.id, nextAction = input.nextAction ? pilotText(input.nextAction, "nextAction") : "", requestFingerprint = pilotHash({ runId, scenario, orderId, lineId, priorVersionId, ownerId, nextAction });
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const run = await storedRun(tx, workspaceId, pilotId, runId), prior = await tx.pilotScenarioObservation.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (run.mode === "live") throw new PilotRunValidationError("scenario", "Record and recheck failure scenarios in a fixture Rehearsal for this exact pilot. Live runs inherit that evidence; never exercise failures against real buyers.");
        if (prior) { if (prior.runId !== runId || (prior.observed as { requestFingerprint?: string }).requestFingerprint !== requestFingerprint) throw new PilotRunValidationError("requestKey", "This retry belongs to another exact scenario observation.", 409); return pilotRunDetail(tx, access, pilotId, runId); }
        const detail = await pilotRunDetail(tx, access, pilotId, runId), owner = detail.people.find((person) => person.id === ownerId);
        if (!owner) throw new PilotRunValidationError("ownerId", "Assign the next action to the current owner or a verified active Operator.");
        const facts = await scenarioFacts(tx, workspaceId, run.pilot.shopId, { scenario, orderId, lineId, priorVersionId });
        if (!facts.passed && !nextAction) throw new PilotRunValidationError("nextAction", "This observed outcome is unresolved. Record its responsible owner and the next safe action.");
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), row = await tx.pilotScenarioObservation.create({ data: { workspaceId, runId, scenario, orderId, lineId, priorVersionId, result: facts.passed ? "passed" : "blocked", observed: pilotJson({ ...facts.observed, requestFingerprint }), fingerprint: facts.fingerprint, ownerId: owner.id, ownerName: owner.name, nextAction: nextAction || "Observed the expected safe workflow outcome; retain the linked source evidence.", actorId: person.id, actorName: person.name, requestKey, createdAt: at } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "pilot_failure_observed", subjectType: "pilot_scenario", subjectId: row.id, version: facts.fingerprint, outcome: facts.passed ? "confirmed" : "held", requestKey, at });
        return pilotRunDetail(tx, access, pilotId, runId);
      });
    },
    complete(actor: WorkspaceActor, workspaceId: string, pilotId: string, runId: string, value: unknown): Promise<PilotRunDetail> {
      const input = pilotFields(value, ["fingerprint", "confirmed", "requestKey"]), requestKey = pilotUuid(input.requestKey, "requestKey");
      if (input.confirmed !== true || typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/u.test(input.fingerprint)) throw new PilotRunValidationError("confirmed", "Explicitly confirm the exact current evidence fingerprint.");
      const fingerprint = input.fingerprint;
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const prior = await tx.pilotRunCompletion.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (prior && (prior.runId !== runId || prior.fingerprint !== fingerprint)) throw new PilotRunValidationError("requestKey", "This retry belongs to another exact run completion.", 409);
        const detail = await pilotRunDetail(tx, access, pilotId, runId);
        if (prior) return detail;
        if (detail.fingerprint !== fingerprint) throw new PilotRunValidationError("fingerprint", "The source evidence changed after review. Inspect the current journey before confirming.", 409);
        if (!detail.ready) throw new PilotRunValidationError("readiness", detail.blockers[0]?.message ?? "Resolve every current evidence blocker.", 409);
        if (detail.completions.some((row) => row.fingerprint === fingerprint)) return detail;
        const snapshot = pilotCompletionSnapshot(detail);
        if (pilotHash(snapshot) !== fingerprint) throw new PilotRunValidationError("fingerprint", "The exact completion evidence could not be reproduced.", 409);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), row = await tx.pilotRunCompletion.create({ data: { workspaceId, runId, fingerprint, snapshot: pilotJson(snapshot), actorId: person.id, actorName: person.name, requestKey, createdAt: at } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: detail.run.mode === "rehearsal" ? "pilot_rehearsal_completed" : "pilot_live_evidence_completed", subjectType: "pilot_run", subjectId: runId, version: row.fingerprint, outcome: "confirmed", requestKey, at });
        return pilotRunDetail(tx, access, pilotId, runId);
      });
    },
  };
}
const pilotIdValue = pilotId;
