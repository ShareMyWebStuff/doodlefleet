"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LaunchRecordForm, launchText } from "@/components/launch-checklists/shared";
import { SupplierField, supplierField } from "@/components/suppliers/shared";
import type { PilotJourneyKind, PilotRunDetail, PilotRunList, PilotScenario } from "@/lib/pilot-runs/policy";

// Keep runtime constants here: the policy module contains server-only validation.
const scenarios: Record<PilotScenario, string> = {
  paid_replay: "Replay a paid-order event",
  supplier_timeout: "Recover a lost supplier response",
  proof_correction: "Correct wording and approve the revised file",
  queued_cancellation: "Cancel an unsent line while queued",
};
const api = (data: { access: { id: string }; pilotId: string }) => `/api/workspaces/${data.access.id}/launch-checklists/${data.pilotId}/runs`;

export function CreatePilotRun({ data }: { data: PilotRunList }) {
  const router = useRouter();
  const [mode, setMode] = useState("rehearsal");
  return <LaunchRecordForm endpoint={api(data)} button="Start pilot run" success="Pilot run created." build={(form) => ({ mode, ...(mode === "live" ? { spendEvidenceId: launchText(form, "spendEvidenceId") } : {}) })} done={(result) => { const detail = result as PilotRunDetail; router.push(`/workspaces/${data.access.id}/launch-checklists/${data.pilotId}/runs/${detail.run.id}`); }}>
    <SupplierField label="Evidence route"><select name="mode" value={mode} onChange={(event) => setMode(event.target.value)} className={supplierField}><option value="rehearsal">Rehearsal - fixture providers</option><option value="live">Live pilot - confirmed live evidence required</option></select></SupplierField>
    {mode === "live" && <SupplierField label="Approved pilot route and spending limit"><select required name="spendEvidenceId" className={supplierField}><option value="">Choose an existing owner authorisation</option>{data.spendAuthorizations.map((spend) => <option key={spend.id} value={spend.id}>{spend.route} - {spend.currency} {(spend.amountMinor / 100).toFixed(2)}</option>)}</select></SupplierField>}
    <p className="text-sm text-muted-foreground">The route is fixed for this run. Starting a run makes no external call, places no order and authorises no charge. Fixture evidence cannot become live evidence.</p>
  </LaunchRecordForm>;
}

export function BindPilotJourney({ data, kind }: { data: PilotRunDetail; kind: PilotJourneyKind }) {
  const candidates = data.candidates.filter((candidate) => !data.journeys.some((journey) => journey.lineId === candidate.lineId));
  if (!candidates.length) return <p className="mt-3 text-sm">No unused order lines match this shop and pilot selection. Import the appropriate receipt through All orders first.</p>;
  return <LaunchRecordForm endpoint={`${api(data)}/${data.run.id}/journeys`} button="Link this journey" success="Journey linked. Its source records will be checked on each request." build={(form) => ({ kind, lineId: launchText(form, "lineId") })}>
    <SupplierField label={`Order line for the ${kind === "standard" ? "standard Kingfisher" : "personalised nursery"} journey`}><select name="lineId" required className={supplierField}><option value="">Select the exact purchased line</option>{candidates.map((candidate) => <option key={candidate.lineId} value={candidate.lineId}>{candidate.sku ?? "Unmatched SKU"} - {candidate.title} - receipt {candidate.receiptId}</option>)}</select></SupplierField>
    <p className="text-sm text-muted-foreground">The link is retained with this run. Use a new run if you selected the wrong purchase.</p>
  </LaunchRecordForm>;
}

export function ObservePilotScenario({ data }: { data: PilotRunDetail }) {
  return <LaunchRecordForm endpoint={`${api(data)}/${data.run.id}/scenarios`} button="Check and record observed outcome" success="The workflow outcome has been checked and recorded." build={(form) => ({ scenario: launchText(form, "scenario"), orderId: launchText(form, "orderId"), ...(launchText(form, "lineId") ? { lineId: launchText(form, "lineId") } : {}), ...(launchText(form, "priorVersionId") ? { priorVersionId: launchText(form, "priorVersionId") } : {}), ownerId: launchText(form, "ownerId"), nextAction: launchText(form, "nextAction") })}>
    <SupplierField label="Failure scenario"><select name="scenario" className={supplierField}>{Object.entries(scenarios).map(([scenario, label]) => <option key={scenario} value={scenario}>{label}</option>)}</select></SupplierField>
    <SupplierField label="Order record ID"><input required name="orderId" maxLength={200} className={supplierField} /></SupplierField>
    <SupplierField label="Affected order-line ID (for proof or cancellation)"><input name="lineId" maxLength={200} className={supplierField} /></SupplierField>
    <SupplierField label="Earlier proof version ID (for correction)"><input name="priorVersionId" maxLength={200} className={supplierField} /></SupplierField>
    <SupplierField label="Person responsible if unresolved"><select name="ownerId" defaultValue={data.access.ownerId} className={supplierField}>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField>
    <SupplierField label="Next action if unresolved"><textarea required name="nextAction" rows={2} maxLength={2000} className={supplierField} /></SupplierField>
    <p className="text-sm text-muted-foreground">This checks existing receipt, worker, proof and cancellation records. A written claim cannot mark a scenario passed. Keep buyer information and credentials out of the next action.</p>
  </LaunchRecordForm>;
}

export function CompletePilotRun({ data }: { data: PilotRunDetail }) {
  return <LaunchRecordForm endpoint={`${api(data)}/${data.run.id}/complete`} button={data.run.mode === "rehearsal" ? "Record rehearsal completion" : "Record live evidence review"} success="Exact run evidence retained. Live expansion sign-off remains a separate decision." build={(form) => ({ fingerprint: data.fingerprint, confirmed: form.get("confirmed") === "on" })}>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I have reviewed both journeys and the scenario outcomes shown in this exact run.</label>
  </LaunchRecordForm>;
}
