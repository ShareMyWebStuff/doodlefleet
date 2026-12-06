import "server-only";
import type { SupplierAccountRecord, SupplierPerson, SupplierReleaseDecision, SupplierShopConfiguration } from "@/lib/supplier-connections/policy";

// Compose this check inside the current workspace transaction before any future
// release. Holds are independent facts, never a caller-clearable boolean.
export function evaluateSupplierRelease(input: {
  workspaceId: string; shopId: string; ownerId: string; configuration: SupplierShopConfiguration;
  account: SupplierAccountRecord | null; fallback: SupplierPerson | null; at: Date;
  healthTtlMs: number; credentialReadable: boolean;
  accountAutoPayment: SupplierReleaseDecision["accountAutoPayment"];
}): SupplierReleaseDecision {
  const { configuration: current, account, at } = input;
  const href = `/workspaces/${input.workspaceId}/shops/${input.shopId}/connections/printshrimp`;
  const holds: SupplierReleaseDecision["holds"] = [];
  const add = (code: string, reason: string) => {
    const section = code === "routing_confirmation_required" ? "routing-confirmation"
      : code.includes("funding") || code.startsWith("account_auto_payment") ? "funding-resolution"
      : code.startsWith("connection") || code.startsWith("credential") || code.includes("permission") ? "supplier-account"
      : "fulfilment-settings";
    holds.push({ code, reason, href: `${href}#${section}` });
  };
  const assigned = Boolean(account && current.connectionId === account.id);
  const fresh = Boolean(account?.lastSuccessfulCheck && account.lastSuccessfulCheck <= at && at.getTime() - account.lastSuccessfulCheck.getTime() <= input.healthTtlMs);
  if (!assigned) add("connection_unassigned", "Assign this shop to its workspace's PrintShrimp account.");
  if (assigned && account) {
    if (account.status !== "disconnected" && !input.credentialReadable) add("credential_unusable", "The saved credential cannot be read securely. Restore the deployment encryption key or reconnect the account.");
    if (account.operationInProgress) add("connection_check_in_progress", "A supplier credential check is still in progress. Wait for its recorded outcome.");
    if (account.status === "disconnected") add("connection_disconnected", "This supplier account is disconnected. Reconnect before DoodleFleet can submit.");
    else if (account.checkOutcome !== "passed" || account.status !== "connected") add("connection_check_failed", account.checkOutcome === "unauthorized" ? "PrintShrimp rejected the credential. Replace or recheck the API key." : account.checkOutcome === "forbidden" ? "PrintShrimp did not permit the credential check. Confirm the account's API access." : "The latest supplier check has not succeeded. Retry the check; the earlier successful check remains in history.");
    if (!fresh) add("connection_check_stale", "There is no successful supplier check within the last 24 hours. Check the connection again.");
    if (!account.permissions.some((permission) => permission.action === "orders:create" && ["checked", "documented_full_key"].includes(permission.basis))) add("submission_permission_missing", "The current credential has no recorded orders:create permission. Verify a documented full-access supplier API key.");
  }
  if (!current.submissionOwner) add("submission_owner_missing", "Record who is responsible for submitting this shop's orders.");
  if (!current.paymentOwner) add("payment_owner_missing", "Record who is responsible for paying this shop's supplier charges.");
  if (!input.fallback) add("fallback_owner_missing", "Assign a manual fallback owner in this workspace.");
  else if (!input.fallback.active) add("fallback_owner_unavailable", "The recorded fallback owner no longer has an active workspace grant. Reassign the fallback.");
  if (current.directForwarding === "active") add("direct_forwarding_active", "Etsy already forwards this shop's orders directly to PrintShrimp. DoodleFleet submission is blocked to prevent duplicate fulfilment.");
  else if (current.directForwarding === "conflicting") add("routing_conflict", "The recorded routes conflict. Check Etsy and PrintShrimp externally and confirm which system submits this shop's orders.");
  else if (current.directForwarding === "unknown") add("routing_unknown", "Confirm externally whether Etsy forwards this shop's orders to PrintShrimp.");
  if (current.submissionRoute !== "peppypress") add("submission_owned_elsewhere", current.submissionRoute === "etsy_direct" ? "Direct Etsy fulfilment owns submission for this shop." : current.submissionRoute === "manual" ? "Manual fulfilment owns submission for this shop." : "Choose who should own submission for this shop.");
  const routing = current.routingConfirmation;
  const routingCurrent = Boolean(assigned && account && routing && routing.actorId === input.ownerId && routing.settingsVersion === current.settingsVersion && routing.credentialGeneration === account.generation && routing.submissionRoute === current.submissionRoute && routing.directForwarding === current.directForwarding);
  if (!routingCurrent) add("routing_confirmation_required", "The owner must explicitly confirm the current route with an external reference. Selecting DoodleFleet alone does not resolve a conflict.");

  let fundingSource: SupplierReleaseDecision["fundingSource"] = "unverified";
  const providerFundingVerified = Boolean(account?.providerFunding.status === "confirmed");
  if (current.paymentMode !== "unconfigured") {
    const global = input.accountAutoPayment;
    if (global.status === "conflicting") add("account_auto_payment_conflict", "The newest external observations disagree about this shared account's auto-payment setting. Recheck PrintShrimp and record one later, consistent observation.");
    else if (global.status === "unverified" || !global.checkedAt || !global.expiresAt || global.checkedAt > at || global.expiresAt <= at) add("account_auto_payment_unverified", "Confirm the shared PrintShrimp account's current auto-payment setting externally. A wallet balance alone does not prove the selected payment process.");
    else if (global.status !== (current.paymentMode === "wallet" ? "on" : "off")) add("account_auto_payment_mismatch", current.paymentMode === "wallet" ? "The latest account-wide observation says auto-payment is off. This shop's wallet process requires it on; check the shared account and other shops before changing it." : "The latest account-wide observation says auto-payment is on. This shop's manual process requires it off to avoid an unintended wallet payment.");
  }
  if (current.paymentMode === "unconfigured") add("payment_mode_missing", "Choose supplier wallet or manual payment and record its responsible owner.");
  else if (account?.providerFunding.status === "failed") add("provider_funding_failed", account.providerFunding.reason === "insufficient_funds" ? "The supplier reports insufficient funding. A manual note cannot override a known supplier funding failure." : "The supplier reports payment unavailable. A fresh supplier confirmation must resolve this failure.");
  else {
    const funding = current.fundingResolution;
    const proofCurrent = Boolean(assigned && account && funding && funding.actorId === input.ownerId && funding.settingsVersion === current.settingsVersion && funding.credentialGeneration === account.generation && funding.paymentMode === current.paymentMode);
    const expectedAutoPayment = current.paymentMode === "wallet" ? "on" : "off";
    if (proofCurrent && funding?.status === "failed") add("manual_funding_failed", "The owner recorded a funding or payment failure. Resolve it externally and record a fresh confirmation.");
    else if (providerFundingVerified && current.paymentMode === "wallet" && account?.capabilities?.walletBalance && fresh && account?.checkOutcome === "passed" && !account.operationInProgress) fundingSource = "provider";
    else if (proofCurrent && funding?.status === "confirmed" && funding.autoPayment === expectedAutoPayment && new Date(funding.checkedAt) <= at && new Date(funding.expiresAt) > at) fundingSource = "merchant_external_confirmation";
    else if (proofCurrent && funding && new Date(funding.expiresAt) <= at) add("funding_confirmation_expired", "The manual funding confirmation has expired. Recheck funding and the selected payment process externally.");
    else add("funding_unverified", current.paymentMode === "wallet" ? "PrintShrimp cannot verify wallet funding through the documented API. The owner must check the supplier wallet and auto-payment externally and record a short-lived manual resolution." : "PrintShrimp cannot verify manual payment through the documented API. The owner must confirm the external manual process and that auto-payment is off.");
  }
  return { eligible: holds.length === 0, checkedAt: at, holds, fallback: input.fallback, providerFundingVerified, fundingSource, accountAutoPayment: input.accountAutoPayment };
}
