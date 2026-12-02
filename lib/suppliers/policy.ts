import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, SupplierSample } from "@/generated/prisma/client";
import { artworkFields, artworkInteger, artworkUuid } from "@/lib/artwork/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { normalizeVariantOptions, ProductValidationError } from "@/lib/products/policy";
import { PRINT_ISO_MM } from "@/lib/prints/geometry";
import { personalisationTime } from "@/lib/personalisation/policy";
import { assertWorkspacePermission, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
export class SupplierValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) {
    super(status, message);
    this.name = "SupplierValidationError";
  }
}
export type SupplierRequirements = {
  widthMm: number;
  heightMm: number;
  minPpi: number;
  maxBytes: number;
  formats: ("png" | "jpeg")[];
};
export type SupplierCosts = {
  unitCostMinor: number | null;
  shippingCostMinor: number | null;
  sampleCostMinor: number | null;
  currency: "GBP" | "EUR" | "USD" | "CAD" | "AUD";
};
export type SupplierFindings = {
  printQuality: "pass" | "fail";
  paper: "pass" | "fail";
  frame: "pass" | "fail" | "not_applicable";
  packaging: "pass" | "fail";
  delivery: "pass" | "fail";
  notes: string;
};
export type SupplierVariantTerms = {
  size: string;
  frame: string;
  finish: string | null;
};
export type SupplierOptionRecord = {
  id: string;
  supplier: {
    id: string;
    name: string;
    website: string | null;
  };
  name: string;
  reference: string;
  variant: SupplierVariantTerms;
  requirements: SupplierRequirements;
  costs: SupplierCosts;
  markets: string[];
  terms: string;
  provenance: {
    kind: "manual" | "verified";
    reference: string;
    checkedAt: string | null;
    checkedBy: {
      id: string;
      name: string;
    } | null;
  };
  withdrawnAt: Date | null;
  withdrawalReason: string | null;
  createdAt: Date;
  creatorName: string;
};
export type SupplierApprovalSnapshot = {
  subjectKind: "supplier_spend" | "supplier_quality";
  option: SupplierOptionRecord;
  sample: {
    id: string;
    variant: {
      id: string;
      sku: string;
      productId: string;
      productName: string;
    };
    print: {
      approvalId: string;
      title: string;
      width: number;
      height: number;
      checksum: string;
    };
    market: string;
    plannedCostMinor: number;
    currency: string;
    notes: string | null;
  };
  inspection: {
    id: string;
    number: number;
    sampleReference: string;
    findings: SupplierFindings;
    overallPass: boolean;
    photos: {
      id: string;
      filename: string;
      contentType: string;
      byteSize: number;
      width: number;
      height: number;
      sha256: string;
    }[];
  } | null;
};
export function supplierFields(value: unknown, allowed: readonly string[]) {
  try {
    return artworkFields(value, allowed);
  }
  catch {
    throw new SupplierValidationError("form", "Provide only the fields supported by this supplier action.");
  }
}
export function supplierText(value: unknown, field: string, maximum = 200): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
    throw new SupplierValidationError(field, `Enter ${field} using 1–${maximum} characters.`);
  return value.trim().normalize("NFC");
}
export function supplierUuid(value: unknown, field: string) {
  try {
    return artworkUuid(value, field);
  }
  catch {
    throw new SupplierValidationError(field, `Choose a valid ${field}.`);
  }
}
export function supplierInteger(value: unknown, field: string, maximum = 1000000000, minimum = 0) {
  try {
    return artworkInteger(value, field, maximum, minimum);
  }
  catch {
    throw new SupplierValidationError(field, `Enter a whole-number ${field} from ${minimum} to ${maximum}.`);
  }
}
export function supplierHash(value: unknown) {
  return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex");
}
export function normalizeMarket(value: unknown): string {
  if (typeof value !== "string")
    throw new SupplierValidationError("market", "Choose a two-letter destination market, for example GB.");
  const market = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/u.test(market))
    throw new SupplierValidationError("market", "Choose a two-letter destination market, for example GB.");
  return market === "UK" ? "GB" : market;
}
export function supplierCurrency(value: unknown): SupplierCosts["currency"] {
  if (typeof value !== "string" || !["GBP", "EUR", "USD", "CAD", "AUD"].includes(value))
    throw new SupplierValidationError("currency", "Use GBP, EUR, USD, CAD or AUD. This slice records two-decimal currencies in minor units.");
  return value as SupplierCosts["currency"];
}
export function supplierUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === "")
    return null;
  try {
    const url = new URL(supplierText(value, "supplierWebsite", 2000));
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
      throw new Error();
    return url.href;
  }
  catch {
    throw new SupplierValidationError("supplierWebsite", "Use an http or https supplier website without credentials.");
  }
}
export function sizeInMillimetres(value: string): {
  widthMm: number;
  heightMm: number;
} | null {
  const normalized = value.trim().normalize("NFKC");
  const iso = /^(A(?:10|[0-9]))(?:\s+(?:portrait|landscape))?$/iu.exec(normalized);
  if (iso) {
    const pair = PRINT_ISO_MM[iso[1].toUpperCase() as keyof typeof PRINT_ISO_MM];
    return { widthMm: pair[0], heightMm: pair[1] };
  }
  const match = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|inch|inches)$/iu.exec(normalized);
  if (!match)
    return null;
  const multiplier = match[3].toLowerCase() === "mm" ? 1 : match[3].toLowerCase() === "cm" ? 10 : 25.4;
  const widthMm = Number(match[1]) * multiplier, heightMm = Number(match[2]) * multiplier;
  return widthMm > 0 && heightMm > 0 && widthMm <= 5000 && heightMm <= 5000 ? { widthMm, heightMm } : null;
}
export function samePhysicalSize(a: {
  widthMm: number;
  heightMm: number;
}, b: {
  widthMm: number;
  heightMm: number;
}) {
  const left = [a.widthMm, a.heightMm].sort((x, y) => x - y), right = [b.widthMm, b.heightMm].sort((x, y) => x - y);
  return left.every((value, index) => Math.abs(value / right[index] - 1) <= 0.005);
}
export function supplierOptionInput(value: unknown, actor: {
  id: string;
  name: string;
}, at: Date) {
  const input = supplierFields(value, ["supplierName", "supplierWebsite", "name", "reference", "variant", "requirements", "costs", "markets", "terms", "provenance", "requestKey"]);
  let normalized: ReturnType<typeof normalizeVariantOptions>;
  try {
    normalized = normalizeVariantOptions(input.variant, "physical");
  }
  catch (error) {
    if (error instanceof ProductValidationError)
      throw new SupplierValidationError(error.field, error.message);
    throw error;
  }
  const variant: SupplierVariantTerms = { size: normalized.size!, frame: normalized.frame!, finish: normalized.finish };
  const raw = supplierFields(input.requirements, ["widthMm", "heightMm", "minPpi", "maxBytes", "formats"]);
  function dimension(value: unknown, name: string) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 5000)
      throw new SupplierValidationError(name, "Record the actual supplier paper dimensions in millimetres, up to 5000 mm per edge.");
    return Math.round(value * 1000) / 1000;
  }
  if (!Array.isArray(raw.formats) || !raw.formats.length || raw.formats.length > 2 || raw.formats.some((format) => format !== "png" && format !== "jpeg"))
    throw new SupplierValidationError("formats", "Record at least one supported PNG/JPEG format.");
  const requirements: SupplierRequirements = {
    widthMm: dimension(raw.widthMm, "widthMm"), heightMm: dimension(raw.heightMm, "heightMm"), minPpi: supplierInteger(raw.minPpi, "minPpi", 1200, 1), maxBytes: supplierInteger(raw.maxBytes, "maxBytes", 1000000000, 1), formats: [...new Set(raw.formats)] as ("png" | "jpeg")[]
  };
  const labelSize = sizeInMillimetres(variant.size);
  if (!labelSize || !samePhysicalSize(labelSize, requirements))
    throw new SupplierValidationError("size", "Use a supported A-series size or width × height with units, matching the recorded supplier dimensions.");
  const money = supplierFields(input.costs, ["unitCostMinor", "shippingCostMinor", "sampleCostMinor", "currency"]);
  const minor = (value: unknown, field: string) => value === null || value === undefined ? null : supplierInteger(value, field);
  const costs: SupplierCosts = {
    unitCostMinor: minor(money.unitCostMinor, "unitCostMinor"), shippingCostMinor: minor(money.shippingCostMinor, "shippingCostMinor"), sampleCostMinor: minor(money.sampleCostMinor, "sampleCostMinor"), currency: supplierCurrency(money.currency)
  };
  if (!Array.isArray(input.markets) || !input.markets.length || input.markets.length > 100)
    throw new SupplierValidationError("markets", "Record the supplier's supported delivery markets.");
  const markets = [...new Set(input.markets.map(normalizeMarket))].sort();
  const source = supplierFields(input.provenance, ["kind", "reference", "checkedAt"]);
  if (source.kind !== "manual" && source.kind !== "verified")
    throw new SupplierValidationError("provenance", "Mark this record as manual or verified; it is never claimed as a live supplier feed.");
  const reference = source.reference === undefined || source.reference === "" ? "" : supplierText(source.reference, "provenanceReference", 2000);
  let checkedAt: string | null = null;
  if (source.checkedAt !== undefined && source.checkedAt !== null && source.checkedAt !== "") {
    const date = personalisationTime(source.checkedAt, "Verification time");
    if (date > at)
      throw new SupplierValidationError("checkedAt", "Verification time cannot be in the future.");
    checkedAt = date.toISOString();
  }
  if (source.kind === "verified" && (!reference || !checkedAt))
    throw new SupplierValidationError("provenance", "Verified records need a supporting reference and the date checked.");
  return {
    supplierName: supplierText(input.supplierName, "supplierName"), supplierWebsite: supplierUrl(input.supplierWebsite), name: supplierText(input.name, "name"), reference: supplierText(input.reference, "reference"), variant, requirements, costs, markets, terms: supplierText(input.terms, "terms", 6000), provenance: {
      kind: source.kind, reference, checkedAt, checkedBy: source.kind === "verified" ? { id: actor.id, name: actor.name } : null
    }, requestKey: input.requestKey === undefined ? null : supplierUuid(input.requestKey, "requestKey")
  };
}
export function normalizeFindings(value: unknown, unframed: boolean): {
  findings: SupplierFindings;
  overallPass: boolean;
} {
  const input = supplierFields(value, ["printQuality", "paper", "frame", "packaging", "delivery", "notes"]);
  for (const field of ["printQuality", "paper", "packaging", "delivery"] as const)
    if (input[field] !== "pass" && input[field] !== "fail")
      throw new SupplierValidationError(field, `Record pass or fail for ${field}.`);
  if (!["pass", "fail", "not_applicable"].includes(input.frame as string) || input.frame === "not_applicable" && !unframed)
    throw new SupplierValidationError("frame", "A framed sample needs a frame pass/fail assessment; Not applicable is for unframed samples.");
  const findings: SupplierFindings = {
    printQuality: input.printQuality as "pass" | "fail", paper: input.paper as "pass" | "fail", frame: input.frame as SupplierFindings["frame"], packaging: input.packaging as "pass" | "fail", delivery: input.delivery as "pass" | "fail", notes: supplierText(input.notes, "notes", 4000)
  };
  return {
    findings, overallPass: Object.entries(findings).filter(([key]) => key !== "notes").every(([, value]) => value === "pass" || value === "not_applicable")
  };
}
export async function assertSupplierSampleEditable(transaction: Prisma.TransactionClient, access: WorkspaceAccess, optionId: string, sampleId: string): Promise<SupplierSample> {
  assertWorkspacePermission(access, "suppliers:edit");
  const sample = await transaction.supplierSample.findFirst({
    where: {
      id: supplierUuid(sampleId, "sampleId"), optionId: supplierUuid(optionId, "optionId"), workspaceId: access.id
    }
  });
  if (!sample)
    throw new WorkspaceAccessError(404, "Supplier sample not found.");
  const latest = await transaction.supplierInspection.findUnique({
    where: { sampleId_number: { sampleId, number: sample.currentInspection } }, include: { request: { select: { status: true } } }
  });
  if (latest?.request && ["pending", "approved"].includes(latest.request.status))
    throw new WorkspaceAccessError(409, "This sample's submitted quality evidence is frozen. Earlier photos and decisions remain available; requested changes need a new inspection.");
  return sample;
}
export async function withSupplierSampleAccess<T>(database: PrismaClient, actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, mode: "read" | "edit", callback: (transaction: Prisma.TransactionClient, access: WorkspaceAccess, sample: SupplierSample) => Promise<T>): Promise<T> {
  return withWorkspaceAccess(database, actor, workspaceId, mode === "edit" ? "suppliers:edit" : "suppliers:read", async (transaction, access) => {
    const sample = mode === "edit" ? await assertSupplierSampleEditable(transaction, access, optionId, sampleId) : await transaction.supplierSample.findFirst({
      where: {
        id: supplierUuid(sampleId, "sampleId"), optionId: supplierUuid(optionId, "optionId"), workspaceId
      }
    });
    if (!sample)
      throw new WorkspaceAccessError(404, "Supplier sample not found.");
    return callback(transaction, access, sample);
  });
}
export async function assertSupplierPhotoRead(transaction: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, optionId: string, sampleId: string, photoId: string) {
  const photo = await transaction.supplierSamplePhoto.findFirst({
    where: {
      id: supplierUuid(photoId, "photoId"), sampleId: supplierUuid(sampleId, "sampleId"), optionId: supplierUuid(optionId, "optionId"), workspaceId: access.id, status: "completed"
    }, select: { id: true }
  });
  if (!photo)
    throw new WorkspaceAccessError(404, "Private sample photo not found.");
  if (access.role !== "reviewer") {
    assertWorkspacePermission(access, "suppliers:read");
    return;
  }
  const request = await transaction.approvalRequest.findFirst({
    where: {
      workspaceId: access.id, subjectKind: "supplier_quality", status: { in: ["pending", "approved", "changes_requested"] }, supplierSampleId: sampleId, approverId: actor.id, authorizedById: access.ownerId, authorizedAt: { not: null }, supplierInspection: { photos: { some: { photoId } } }
    }, select: { id: true }
  });
  if (!request)
    throw new WorkspaceAccessError(403, "This photo is not retained in a quality review currently assigned to you.");
}
