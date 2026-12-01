export const SERVICE_PACKAGES = ["launch", "manage", "grow", "expand"] as const;
export type ServicePackage = typeof SERVICE_PACKAGES[number];
export const SERVICE_PACKAGE_LABELS: Record<ServicePackage, string> = { launch: "Launch", manage: "Manage", grow: "Grow", expand: "Expand" };
export const SERVICE_PLAN_TEXT_FIELDS = ["goals", "includedWork", "excludedWork", "deliverables", "milestones", "responsibilities", "serviceHours", "responseTargets", "escalationContact", "feeBasis", "publicationAuthority", "spendingAuthority", "refundAuthority"] as const;
export const SERVICE_PLAN_MONEY_FIELDS = ["feeAmount", "spendLimitAmount", "advertisingSpendLimitAmount", "refundLimitAmount"] as const;
export const SERVICE_PLAN_ALLOWANCE_FIELDS = ["listingAllowance", "revisionAllowance"] as const;
export const TERM_FIELDS = ["package", ...SERVICE_PLAN_TEXT_FIELDS, "currency", ...SERVICE_PLAN_MONEY_FIELDS, ...SERVICE_PLAN_ALLOWANCE_FIELDS] as const;
export type ServicePlanTerms = { package: ServicePackage | null; currency: string | null }
  & Record<typeof SERVICE_PLAN_TEXT_FIELDS[number], string | null>
  & Record<typeof SERVICE_PLAN_MONEY_FIELDS[number], string | null>
  & Record<typeof SERVICE_PLAN_ALLOWANCE_FIELDS[number], number | null>;
export class ServicePlanPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "ServicePlanPolicyError"; }
}

export function normalizeServicePlanTerms(input: unknown, options: { complete?: boolean } = {}): ServicePlanTerms {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((field) => !(TERM_FIELDS as readonly string[]).includes(field))) {
    throw new ServicePlanPolicyError("Provide only the supported service plan terms.");
  }
  const source = input as Record<string, unknown>;
  const result: Record<string, string | number | null> = {};
  for (const field of TERM_FIELDS) {
    const value = Object.hasOwn(source, field) ? source[field] : undefined;
    if (value === undefined || value === null || (typeof value === "string" && !value.trim())) { result[field] = null; continue; }
    if ((SERVICE_PLAN_ALLOWANCE_FIELDS as readonly string[]).includes(field)) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000) throw new ServicePlanPolicyError("Listing and per-listing revision allowances must be whole numbers from 0 to 1,000,000.");
      result[field] = value; continue;
    }
    if (typeof value !== "string" || /\u0000/u.test(value)) throw new ServicePlanPolicyError("Service plan text and monetary amounts must be plain text.");
    const clean = value.trim();
    if (field === "package") {
      if (!(SERVICE_PACKAGES as readonly string[]).includes(clean)) throw new ServicePlanPolicyError("Choose Launch, Manage, Grow or Expand.");
      result[field] = clean;
    } else if (field === "currency") {
      if (!/^[a-zA-Z]{3}$/.test(clean)) throw new ServicePlanPolicyError("Use a three-letter currency code.");
      result[field] = clean.toUpperCase();
    } else if ((SERVICE_PLAN_MONEY_FIELDS as readonly string[]).includes(field)) {
      // No floating-point conversion or rounding. Null means unknown; '0.00'
      // explicitly records zero monetary authority or a zero commercial fee.
      if (!/^\d+(?:\.\d{1,2})?$/.test(clean) || clean.length > 32) throw new ServicePlanPolicyError("Use a nonnegative decimal amount with at most two decimal places.");
      const [whole, fraction = ""] = clean.split(".");
      const integer = whole.replace(/^0+(?=\d)/, "");
      if (integer.length > 9) throw new ServicePlanPolicyError("Monetary amounts must be no greater than 999999999.99.");
      result[field] = `${integer}.${fraction.padEnd(2, "0")}`;
    } else {
      if (clean.length > (field === "escalationContact" ? 500 : 4000)) throw new ServicePlanPolicyError(`${field === "escalationContact" ? "Escalation contact" : "Service plan text"} is too long.`);
      result[field] = clean;
    }
  }
  if (options.complete && TERM_FIELDS.some((field) => result[field] === null)) throw new ServicePlanPolicyError("Complete every service plan term before submitting. Enter explicit zero values where no allowance or spending is authorised.");
  return result as ServicePlanTerms;
}
