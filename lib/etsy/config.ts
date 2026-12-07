import "server-only";

export const ETSY_SCOPES = ["shops_r"] as const;
export const ETSY_IMPORT_SCOPES = ["shops_r", "listings_r"] as const;
export const ETSY_PUBLISH_SCOPES = ["shops_r", "listings_r", "listings_w"] as const;
export const ETSY_RECEIPT_SCOPES = ["shops_r", "transactions_r"] as const;
export const ETSY_SHIPMENT_SCOPES = ["shops_r", "transactions_r", "transactions_w"] as const;
export const ETSY_SUPPORTED_SCOPES = ["shops_r", "listings_r", "listings_w", "listings_d", "transactions_r", "transactions_w"] as const;
export type EtsyListingConsentPurpose = "read" | "state" | "delete";
export function etsyListingConsentScopes(config: EtsyConfiguration, purpose: EtsyListingConsentPurpose, previouslyGranted: readonly string[] = []): string[] {
  const required = ["shops_r", "listings_r", ...(purpose === "state" ? ["listings_w"] : purpose === "delete" ? ["listings_d"] : [])];
  const scopes = [...new Set([...required, ...previouslyGranted])];
  if (scopes.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope) || !config.deployment.approvedScopes.includes(scope))) throw new EtsyConfigurationError(`Record the app's actual approval for ${required.join(", ")} and retained permissions before requesting this consent.`);
  return scopes;
}
// Additional read consent is requested only when the deployment's recorded
// app approval permits it. An existing token does not inherit that permission.
export function etsyConsentScopes(config: EtsyConfiguration): string[] { return [...(ETSY_PUBLISH_SCOPES.every((scope) => config.deployment.approvedScopes.includes(scope)) ? ETSY_PUBLISH_SCOPES : config.deployment.approvedScopes.includes("listings_r") ? ETSY_IMPORT_SCOPES : ETSY_SCOPES)]; }
/** Additional order access requires a separate explicit merchant consent. */
export function etsyReceiptConsentScopes(config: EtsyConfiguration, previouslyGranted: readonly string[] = []): string[] {
  const requested = [...new Set([...ETSY_RECEIPT_SCOPES, ...previouslyGranted])];
  if (requested.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope) || !config.deployment.approvedScopes.includes(scope))) throw new EtsyConfigurationError("Record the deployment's actual approval for transactions_r and its retained connection permissions before requesting order-read consent.");
  return requested;
}
/** Shipment notifications require separate endpoint approval as well as an
 * explicitly requested merchant order-write grant. Ordinary consent stays read
 * only even when the deployment can use this endpoint. */
export function etsyShipmentEndpointApproval(config: EtsyConfiguration) {
  const reference = config.deployment.shipmentEndpointApproval?.reference ?? null, approvedAt = config.deployment.shipmentEndpointApproval?.approvedAt ?? null;
  return { approved: Boolean(reference && reference.length <= 240 && !/[\u0000-\u001f\u007f]/u.test(reference) && validDate(approvedAt)), reference, approvedAt };
}
export function etsyDispatchConsentScopes(config: EtsyConfiguration, previouslyGranted: readonly string[] = []): string[] {
  const requested = [...new Set([...ETSY_SHIPMENT_SCOPES, ...previouslyGranted])];
  if (!etsyShipmentEndpointApproval(config).approved || requested.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope) || !config.deployment.approvedScopes.includes(scope))) throw new EtsyConfigurationError("Record the actual createReceiptShipment endpoint approval and transactions_w scope approval before requesting shipment-notification consent.");
  return requested;
}
export function etsyShipmentConfigurationIssue(config: EtsyConfiguration): string | null {
  const issue = etsyConfigurationIssue(config); if (issue) return issue;
  if (!ETSY_SHIPMENT_SCOPES.every((scope) => config.deployment.approvedScopes.includes(scope))) return "Record this deployment's actual approval for transactions_r and transactions_w before notifying Etsy of dispatch.";
  if (!etsyShipmentEndpointApproval(config).approved) return "Etsy must separately approve this app for createReceiptShipment. Record that endpoint approval; commercial access and OAuth scopes alone are insufficient.";
  return null;
}
export const ETSY_CALLBACK_PATH = "/api/etsy/callback";
export type EtsyAppAccessLevel = "disabled" | "seller" | "personal" | "commercial";
export type EtsyDeployment = {
  accessLevel: EtsyAppAccessLevel;
  approvalReference: string | null;
  approvedAt: string | null;
  approvedScopes: string[];
  allowedUserIds: string[];
  allowedEtsyUserIds: string[];
  shipmentEndpointApproval?: { reference: string | null; approvedAt: string | null };
};
export type EtsyConfiguration = {
  clientId: string;
  sharedSecret: string;
  redirectUri: string;
  encryptionKey: string;
  deployment: EtsyDeployment;
  configurationIssue?: string | null;
};
export class EtsyConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "EtsyConfigurationError"; }
}

function values(value: string | undefined) { return [...new Set((value ?? "").split(/[\s,]+/u).map((entry) => entry.trim()).filter(Boolean))]; }
function validDate(value: string | null) {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/u.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value && value <= new Date().toISOString().slice(0, 10));
}
function keyValid(value: string) { return /^[A-Za-z0-9+/]{43}=$/u.test(value) && Buffer.from(value, "base64").length === 32 && Buffer.from(value, "base64").toString("base64") === value; }
export function etsyConfigurationIssue(config: EtsyConfiguration): string | null {
  if (config.deployment.accessLevel === "disabled") return "Etsy connections are disabled for this deployment.";
  if (config.configurationIssue) return config.configurationIssue;
  if (!config.clientId || !config.sharedSecret || /[\r\n:]/u.test(config.clientId + config.sharedSecret)) return "Set the Etsy app keystring and shared secret before connecting a shop.";
  if (!keyValid(config.encryptionKey)) return "Set a stable 32-byte base64 ETSY_TOKEN_ENCRYPTION_KEY before connecting a shop.";
  if (!config.redirectUri) return "Register and configure the Etsy callback URL before connecting a shop.";
  if (!config.deployment.approvalReference || config.deployment.approvalReference.length > 240 || /[\r\n]/u.test(config.deployment.approvalReference) || !validDate(config.deployment.approvedAt)) return "Record the deployment's actual Etsy app approval reference and approval date.";
  if (!ETSY_SCOPES.every((scope) => config.deployment.approvedScopes.includes(scope))) return "The recorded Etsy app approval must permit the shops_r scope.";
  if (config.deployment.accessLevel !== "commercial" && (!config.deployment.allowedUserIds.length || !config.deployment.allowedEtsyUserIds.length || config.deployment.allowedEtsyUserIds.some((id) => !/^[1-9]\d{0,18}$/u.test(id)))) return "Configure the explicitly permitted DoodleFleet accounts and Etsy account IDs for own-shop access.";
  return null;
}
export function assertEtsyConfigured(config: EtsyConfiguration): void {
  const issue = etsyConfigurationIssue(config);
  if (issue) throw new EtsyConfigurationError(issue);
}
export function assertEtsyInitiatorAllowed(config: EtsyConfiguration, userId: string): void {
  assertEtsyConfigured(config);
  if (config.deployment.accessLevel !== "commercial" && !config.deployment.allowedUserIds.includes(userId)) throw new EtsyConfigurationError("This deployment is restricted to explicitly permitted own-shop accounts. Third-party onboarding requires matching app approval.");
}
export function assertEtsyIdentityAllowed(config: EtsyConfiguration, etsyUserId: string): void {
  assertEtsyConfigured(config);
  if (config.deployment.accessLevel !== "commercial" && !config.deployment.allowedEtsyUserIds.includes(etsyUserId)) throw new EtsyConfigurationError("The authorised Etsy account is outside this deployment's permitted own-shop access.");
}
export function etsyDeploymentSummary(config: EtsyConfiguration, userId?: string) {
  const issue = etsyConfigurationIssue(config);
  const permitted = config.deployment.accessLevel === "commercial" || Boolean(userId && config.deployment.allowedUserIds.includes(userId));
  return {
    accessLevel: config.deployment.accessLevel,
    approvalReference: config.deployment.approvalReference,
    approvedAt: config.deployment.approvedAt,
    approvedScopes: [...config.deployment.approvedScopes],
    thirdPartyEnabled: !issue && config.deployment.accessLevel === "commercial",
    canInitiate: !issue && permitted,
    issue: issue ?? (!permitted ? "This account is outside the deployment's permitted own-shop access." : null),
  };
}
export function readEtsyConfiguration(environment: Record<string, string | undefined> = process.env): EtsyConfiguration {
  const rawLevel = environment.ETSY_APP_ACCESS_LEVEL?.trim() ?? "disabled";
  const level = ["disabled", "seller", "personal", "commercial"].includes(rawLevel) ? rawLevel as EtsyAppAccessLevel : "disabled";
  let redirectUri = environment.ETSY_REDIRECT_URI?.trim() ?? "";
  let issue: string | null = rawLevel !== level ? "Choose a supported Etsy app-access level." : null;
  try {
    const base = new URL(environment.BETTER_AUTH_URL ?? "");
    if (base.username || base.password || base.search || base.hash || base.pathname !== "/") throw new Error();
    redirectUri ||= base.origin + ETSY_CALLBACK_PATH;
    const redirect = new URL(redirectUri);
    if (redirect.protocol !== "https:" || redirect.origin !== base.origin || redirect.pathname !== ETSY_CALLBACK_PATH || redirect.username || redirect.password || redirect.search || redirect.hash) throw new Error();
  } catch { issue ??= "Etsy requires an exact registered HTTPS callback on this deployment's BETTER_AUTH_URL origin at /api/etsy/callback."; }
  return {
    clientId: environment.ETSY_CLIENT_ID?.trim() ?? "",
    sharedSecret: environment.ETSY_SHARED_SECRET?.trim() ?? "",
    redirectUri,
    encryptionKey: environment.ETSY_TOKEN_ENCRYPTION_KEY?.trim() ?? "",
    deployment: {
      accessLevel: level,
      approvalReference: environment.ETSY_APP_APPROVAL_REFERENCE?.trim() || null,
      approvedAt: environment.ETSY_APP_APPROVED_AT?.trim() || null,
      approvedScopes: values(environment.ETSY_APP_APPROVED_SCOPES),
      shipmentEndpointApproval: { reference: environment.ETSY_SHIPMENT_ENDPOINT_APPROVAL_REFERENCE?.trim() || null, approvedAt: environment.ETSY_SHIPMENT_ENDPOINT_APPROVED_AT?.trim() || null },
      allowedUserIds: values(environment.ETSY_ALLOWED_USER_IDS),
      allowedEtsyUserIds: values(environment.ETSY_ALLOWED_ETSY_USER_IDS),
    },
    configurationIssue: issue,
  };
}
