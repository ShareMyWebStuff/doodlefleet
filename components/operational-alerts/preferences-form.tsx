"use client";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";
import type { OperationalAlertPreferences } from "@/lib/operational-alerts/policy";
import { alertLabels } from "./labels";

export function NotificationPreferencesForm({ data }: { data: OperationalAlertPreferences }) {
  const save = useWorkspaceSave("Your notification preferences could not be saved.");
  return <form className="mt-5 space-y-5" onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), input = { emailTypes: form.getAll("emailTypes").map(String) };
    await save.save(`/api/workspaces/${data.access.id}/notification-preferences`, "POST", { ...input, requestKey: save.requestKey(input) }, "Your preferences are saved for this workspace. In-app alerts remain available.");
  }}><fieldset disabled={save.busy} className="min-w-0 space-y-4"><legend className="font-semibold">Email me about</legend>{Object.entries(alertLabels).map(([type, label]) => <label key={type} className="flex min-h-11 items-start gap-3 rounded-lg border p-4 text-sm"><input name="emailTypes" type="checkbox" value={type} defaultChecked={data.emailTypes.includes(type as typeof data.emailTypes[number])} className="mt-0.5 size-5 shrink-0 accent-primary" /><span>{label}</span></label>)}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : "Save notification preferences"}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}
