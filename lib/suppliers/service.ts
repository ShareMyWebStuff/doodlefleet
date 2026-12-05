import "server-only";
import { assertImpactReviewRequired } from "@/lib/catalogue-impact/guard";
import { assertProductActiveForNewWork } from "@/lib/products/lifecycle";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { computePrintGeometry, normalizePrintRenderSettings, normalizePrintSettings, printInches } from "@/lib/prints/geometry";
import { supplierPhotoRecord, type SupplierSamplePhotoRecord } from "@/lib/suppliers/photos";
import { assertSupplierSampleEditable, normalizeFindings, normalizeMarket, samePhysicalSize, sizeInMillimetres, supplierCurrency, supplierFields, supplierHash, supplierInteger, supplierOptionInput, supplierText, supplierUuid, SupplierValidationError, type SupplierApprovalSnapshot, type SupplierCosts, type SupplierFindings, type SupplierOptionRecord, type SupplierRequirements, type SupplierVariantTerms } from "@/lib/suppliers/policy";
import { listApprovalApprovers, requestSupplierApprovalInTransaction, supersedeSupplierApprovalsInTransaction } from "@/lib/workspaces/approvals";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
const optionInclude = { supplier: { select: { id: true, name: true, website: true } } } as const;
const printInclude = {
  render: true, revision: { include: { inputVersion: true, review: true, renders: { include: { render: true } } } }
} as const;
const requestSelect = {
  id: true, subjectKind: true, status: true, decisionActorName: true, decisionAt: true, decisionReason: true
} as const;
const sampleInclude = {
  variant: { include: { product: { select: { id: true, name: true } } } }, printApproval: { include: printInclude }, requests: { select: requestSelect }, photos: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] }, inspections: {
    include: {
      photos: { include: { photo: true }, orderBy: { position: "asc" as const } }, request: { select: requestSelect }
    }, orderBy: { number: "desc" as const }
  }
} satisfies Prisma.SupplierSampleInclude;
const mappingInclude = { option: { select: { name: true } }, variant: { select: { sku: true } } } as const;
type StoredOption = Prisma.SupplierOptionGetPayload<{
  include: typeof optionInclude;
}>;
type StoredSample = Prisma.SupplierSampleGetPayload<{
  include: typeof sampleInclude;
}>;
type StoredPrint = Prisma.PrintApprovalGetPayload<{
  include: typeof printInclude;
}>;
type StoredMapping = Prisma.SupplierVariantMappingGetPayload<{
  include: typeof mappingInclude;
}>;
type RequestSummary = {
  id: string;
  status: string;
  decision: {
    actorName: string;
    at: Date;
    reason: string | null;
  } | null;
};
export type SupplierSampleRecord = {
  id: string;
  optionId: string;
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
  createdAt: Date;
  spendRequest: RequestSummary | null;
  inspections: {
    id: string;
    number: number;
    sampleReference: string;
    findings: SupplierFindings;
    overallPass: boolean;
    photoIds: string[];
    createdAt: Date;
    actorName: string;
    request: RequestSummary | null;
  }[];
  photos: SupplierSamplePhotoRecord[];
};
export type MappingRecord = {
  id: string;
  number: number;
  productId: string;
  variantId: string;
  sku: string;
  market: string;
  optionId: string;
  optionName: string;
  printApprovalId: string;
  createdAt: Date;
  actorName: string;
};
export type ProductionEligibility = {
  access: WorkspaceAccess;
  productId: string;
  variantId: string;
  market: string;
  digital: boolean;
  productionReady: boolean;
  blockers: {
    code: "missing_mapping" | "incompatible_specs" | "unsupported_market" | "missing_signoff" | "withdrawn_option" | "retired_variant" | "unapproved_print";
    message: string;
    href: string;
  }[];
  mapping: MappingRecord | null;
  candidate?: {
    optionId: string;
    printApprovalId: string;
  };
};
type Approvers = Awaited<ReturnType<typeof listApprovalApprovers>>;
export type SupplierOptionDetail = {
  access: WorkspaceAccess;
  option: SupplierOptionRecord;
  samples: SupplierSampleRecord[];
  mappings: MappingRecord[];
  approvers: Approvers;
  permissions: {
    canEdit: boolean;
  };
};
export type SupplierSampleDetail = {
  access: WorkspaceAccess;
  option: SupplierOptionRecord;
  sample: SupplierSampleRecord;
  approvers: Approvers;
  permissions: {
    canEdit: boolean;
  };
};
export type SupplierOptions = {
  access: WorkspaceAccess;
  variants: {
    id: string;
    sku: string;
    productId: string;
    productName: string;
    artworkId: string;
    size: string | null;
    frame: string | null;
    finish: string | null;
  }[];
  prints: {
    id: string;
    approvalId: string;
    title: string;
    artworkId: string;
    preparationId: string;
    revision: number;
    width: number;
    height: number;
    widthMm: number;
    heightMm: number;
    format: "png" | "jpeg";
  }[];
  approvers: Approvers;
};
function clone<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function optionRecord(row: StoredOption): SupplierOptionRecord {
  return {
    id: row.id, supplier: row.supplier, name: row.name, reference: row.reference, variant: clone<SupplierVariantTerms>(row.variant), requirements: clone<SupplierRequirements>(row.requirements), costs: clone<SupplierCosts>(row.costs), markets: row.markets, terms: row.terms, provenance: clone<SupplierOptionRecord["provenance"]>(row.provenance), withdrawnAt: row.withdrawnAt, withdrawalReason: row.withdrawalReason, createdAt: row.createdAt, creatorName: row.creatorName
  };
}
function requestRecord(row: {
  id: string;
  status: string;
  decisionActorName: string | null;
  decisionAt: Date | null;
  decisionReason: string | null;
} | null | undefined): RequestSummary | null {
  return row ? {
    id: row.id, status: row.status, decision: row.decisionActorName && row.decisionAt ? { actorName: row.decisionActorName, at: row.decisionAt, reason: row.decisionReason } : null
  } : null;
}
function sampleRecord(row: StoredSample): SupplierSampleRecord {
  return {
    id: row.id, optionId: row.optionId, variant: {
      id: row.variantId, sku: row.variant.sku, productId: row.productId, productName: row.variant.product.name
    }, print: {
      approvalId: row.printApprovalId, title: row.printApproval.revision.title, width: row.printApproval.render.outputWidth!, height: row.printApproval.render.outputHeight!, checksum: row.printApproval.outputChecksum
    }, market: row.market, plannedCostMinor: row.plannedCostMinor, currency: row.currency, notes: row.notes, createdAt: row.createdAt, spendRequest: requestRecord(row.requests.find((request) => request.subjectKind === "supplier_spend")), inspections: row.inspections.map((inspection) => ({
      id: inspection.id, number: inspection.number, sampleReference: inspection.sampleReference, findings: clone<SupplierFindings>(inspection.findings), overallPass: inspection.overallPass, photoIds: inspection.photos.map((photo) => photo.photoId), createdAt: inspection.createdAt, actorName: inspection.actorName, request: requestRecord(inspection.request)
    })), photos: row.photos.map(supplierPhotoRecord)
  };
}
function mappingRecord(row: StoredMapping): MappingRecord {
  return {
    id: row.id, number: row.number, productId: row.productId, variantId: row.variantId, sku: row.variant.sku, market: row.market, optionId: row.optionId, optionName: row.option.name, printApprovalId: row.printApprovalId, createdAt: row.createdAt, actorName: row.actorName
  };
}
async function option(transaction: Prisma.TransactionClient, workspaceId: string, id: string) {
  const row = await transaction.supplierOption.findFirst({ where: { id: supplierUuid(id, "optionId"), workspaceId }, include: optionInclude });
  if (!row)
    throw new WorkspaceAccessError(404, "Supplier option not found.");
  return row;
}
async function sample(transaction: Prisma.TransactionClient, workspaceId: string, optionId: string, id: string) {
  const row = await transaction.supplierSample.findFirst({ where: { id: supplierUuid(id, "sampleId"), optionId, workspaceId }, include: sampleInclude });
  if (!row)
    throw new WorkspaceAccessError(404, "Supplier sample not found.");
  return row;
}
async function optionDetail(transaction: Prisma.TransactionClient, access: WorkspaceAccess, optionId: string): Promise<SupplierOptionDetail> {
  const row = await option(transaction, access.id, optionId);
  const samples = await transaction.supplierSample.findMany({
    where: { optionId, workspaceId: access.id }, include: sampleInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }]
  });
  const mappings = await transaction.supplierVariantMapping.findMany({
    where: { optionId, workspaceId: access.id }, include: mappingInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }]
  });
  return {
    access, option: optionRecord(row), samples: samples.map(sampleRecord), mappings: mappings.map(mappingRecord), approvers: await listApprovalApprovers(transaction, access), permissions: { canEdit: true }
  };
}
async function sampleDetail(transaction: Prisma.TransactionClient, access: WorkspaceAccess, optionId: string, sampleId: string): Promise<SupplierSampleDetail> {
  return {
    access, option: optionRecord(await option(transaction, access.id, optionId)), sample: sampleRecord(await sample(transaction, access.id, optionId, sampleId)), approvers: await listApprovalApprovers(transaction, access), permissions: { canEdit: true }
  };
}
async function variant(transaction: Prisma.TransactionClient, workspaceId: string, productId: string, variantId: string) {
  const row = await transaction.productVariant.findFirst({
    where: {
      id: supplierUuid(variantId, "variantId"), productId: supplierUuid(productId, "productId"), workspaceId
    }, include: { product: { select: { id: true, name: true, type: true, sourceArtworkId: true } } }
  });
  if (!row)
    throw new WorkspaceAccessError(404, "Product variant not found.");
  return row;
}
function checkedPrint(row: StoredPrint) {
  const revision = row.revision;
  const render = row.render;
  const settings = normalizePrintSettings(revision.settings);
  const geometry = computePrintGeometry(revision.inputVersion, settings);
  const full = normalizePrintRenderSettings(render.settings);
  const review = revision.review;
  const proof = review ? revision.renders.find((link) => link.renderId === review.renderId && link.purpose === "preview") : null;
  if (render.status !== "completed" || render.outputSha256 !== row.outputChecksum || !render.outputByteSize || !render.outputWidth || !render.outputHeight || row.settingsHash !== revision.settingsHash || row.reviewId !== review?.id || !review?.clippingConfirmed || review.settingsHash !== revision.settingsHash || !proof || proof.render.outputSha256 !== review.previewChecksum || proof.render.rendererVersion !== render.rendererVersion || full.kind !== "print-full" || render.inputVersionId !== revision.inputVersionId || full.source.width !== revision.inputVersion.width || full.source.height !== revision.inputVersion.height || supplierHash(full.crop) !== supplierHash(geometry.crop) || supplierHash(full.print) !== supplierHash(settings) || !revision.renders.some((link) => link.purpose === "full" && link.renderId === render.id) || !geometry.qualityPass || geometry.trimIssues.length || !geometry.outputWithinLimits || render.outputWidth !== geometry.outputPixels.width || render.outputHeight !== geometry.outputPixels.height || render.outputContentType !== (settings.format === "png" ? "image/png" : "image/jpeg"))
    throw new Error("unapproved_print");
  return {
    settings, geometry, widthMm: printInches(settings.size.width, settings.size.unit) * 25.4, heightMm: printInches(settings.size.height, settings.size.unit) * 25.4, format: settings.format
  };
}
async function evaluateProductionEligibilityInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, productId: string, variantId: string, input: {
  market: string;
  candidate?: {
    optionId: string;
    printApprovalId: string;
  };
}, requirePrimaryMapping: boolean): Promise<ProductionEligibility> {
  const row = await variant(transaction, access.id, productId, variantId);
  const market = normalizeMarket(input.market);
  const current = await transaction.supplierVariantMapping.findFirst({
    where: { variantId, workspaceId: access.id, market }, include: mappingInclude, orderBy: { number: "desc" }
  });
  const base = `/workspaces/${access.id}/products/${productId}/variants/${variantId}?market=${market}`;
  const blockers: ProductionEligibility["blockers"] = [];
  const add = (code: ProductionEligibility["blockers"][number]["code"], message: string, href = base) => {
    if (!blockers.some((item) => item.code === code))
      blockers.push({ code, message, href });
  };
  if (row.status === "archived")
    add("retired_variant", "This variant is retired. Its historical mapping remains available, but it is not production ready.");
  if (row.product.type === "digital")
    return {
      access, productId, variantId, market, digital: true, productionReady: !blockers.length, blockers, mapping: current ? mappingRecord(current) : null
    };
  if (requirePrimaryMapping && !current)
    add("missing_mapping", `No supplier mapping is recorded for ${market}. Select an option and approved print for this exact market.`);
  const chosen = input.candidate ?? (current ? { optionId: current.optionId, printApprovalId: current.printApprovalId } : null);
  if (chosen) {
    const supplierOption = await transaction.supplierOption.findFirst({
      where: { id: supplierUuid(chosen.optionId, "optionId"), workspaceId: access.id }, include: optionInclude
    });
    const print = await transaction.printApproval.findFirst({
      where: { id: supplierUuid(chosen.printApprovalId, "printApprovalId"), workspaceId: access.id }, include: printInclude
    });
    if (!supplierOption)
      add("incompatible_specs", "Choose a supplier option in this workspace.");
    else {
      const record = optionRecord(supplierOption), requirements = record.requirements;
      const optionHref = `/workspaces/${access.id}/suppliers/options/${record.id}`;
      if (record.withdrawnAt)
        add("withdrawn_option", "This exact supplier option has been withdrawn. Select another current option; previous specifications remain in history.", optionHref);
      if (!record.markets.includes(market))
        add("unsupported_market", `This supplier option does not record support for ${market}. A signoff or mapping for another market cannot substitute.`, optionHref);
      const physicalSize = row.size ? sizeInMillimetres(row.size) : null;
      const frame = (row.frame?.trim() || "Unframed").normalize("NFKC").toLowerCase();
      const finish = (row.finish ?? "").trim().normalize("NFKC").toLowerCase();
      if (!physicalSize || !samePhysicalSize(physicalSize, requirements) || frame !== record.variant.frame.normalize("NFKC").toLowerCase() || finish !== (record.variant.finish ?? "").normalize("NFKC").toLowerCase())
        add("incompatible_specs", "The variant's actual size, frame or finish does not match this exact supplier option.", optionHref);
      if (print) {
        try {
          const checked = checkedPrint(print);
          if (print.revision.artworkId !== row.product.sourceArtworkId || !samePhysicalSize(checked, requirements) || !requirements.formats.includes(checked.format) || checked.settings.ppi < requirements.minPpi || print.render.outputWidth! + 0.51 < checked.widthMm / 25.4 * requirements.minPpi || print.render.outputHeight! + 0.51 < checked.heightMm / 25.4 * requirements.minPpi || checked.geometry.effectivePpi.minimum < requirements.minPpi || print.render.outputByteSize! > requirements.maxBytes)
            add("incompatible_specs", "The approved print must match this product artwork, paper dimensions, format, effective source PPI and supplier byte limit.", `/workspaces/${access.id}/artwork/${row.product.sourceArtworkId}/prints/${print.revision.preparationId}`);
        }
        catch {
          add("unapproved_print", "This file no longer has a valid exact PP-015 full-file approval and passing preflight.", `/workspaces/${access.id}/artwork/${row.product.sourceArtworkId}`);
        }
      }
      const signoff = await transaction.supplierInspection.findFirst({
        where: {
          optionId: record.id, workspaceId: access.id, overallPass: true, sample: { market }, request: { subjectKind: "supplier_quality", status: "approved" }
        }, select: { id: true }
      });
      if (!signoff)
        add("missing_signoff", `This supplier option has no passing, explicitly approved quality sample for ${market}. Spend approval alone is insufficient.`, optionHref);
    }
    if (!print)
      add("unapproved_print", "Select a genuinely approved full print file from this workspace.", `/workspaces/${access.id}/artwork/${row.product.sourceArtworkId}`);
  }
  return {
    access, productId, variantId, market, digital: false, productionReady: !blockers.length, blockers, mapping: current ? mappingRecord(current) : null, ...(input.candidate ? { candidate: input.candidate } : {})
  };
}
export function productionEligibilityInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, productId: string, variantId: string, input: {
  market: string;
  candidate?: { optionId: string; printApprovalId: string };
}): Promise<ProductionEligibility> {
  return evaluateProductionEligibilityInTransaction(transaction, access, productId, variantId, input, true);
}
/** Evaluate a proposed option without changing or requiring the primary mapping. */
export function candidateProductionEligibilityInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, productId: string, variantId: string, input: {
  market: string;
  optionId: string;
  printApprovalId: string;
}): Promise<ProductionEligibility> {
  return evaluateProductionEligibilityInTransaction(transaction, access, productId, variantId, { market: input.market, candidate: { optionId: input.optionId, printApprovalId: input.printApprovalId } }, false);
}
async function mappingDetail(transaction: Prisma.TransactionClient, access: WorkspaceAccess, productId: string, variantId: string, market: string) {
  const checked = await productionEligibilityInTransaction(transaction, access, productId, variantId, { market });
  const history = await transaction.supplierVariantMapping.findMany({
    where: { variantId, workspaceId: access.id, market: checked.market }, include: mappingInclude, orderBy: { number: "desc" }
  });
  return { access, mapping: checked.mapping, history: history.map(mappingRecord), eligibility: checked };
}
async function supplierEvent(transaction: Prisma.TransactionClient, workspaceId: string, optionId: string, actor: {
  id: string;
  name: string;
}, event: string, details: Prisma.InputJsonObject, at: Date, sampleId: string | null = null, mappingId: string | null = null) {
  await transaction.supplierEvent.create({
    data: {
      workspaceId, optionId, sampleId, mappingId, event, details, actorId: actor.id, actorName: actor.name, createdAt: at
    }
  });
}
function approvalSnapshot(kind: SupplierApprovalSnapshot["subjectKind"], option: StoredOption, sample: StoredSample, inspectionId?: string): SupplierApprovalSnapshot {
  const record = sampleRecord(sample);
  const inspection = inspectionId ? sample.inspections.find((entry) => entry.id === inspectionId) : null;
  return {
    subjectKind: kind, option: optionRecord(option), sample: {
      id: record.id, variant: record.variant, print: record.print, market: record.market, plannedCostMinor: record.plannedCostMinor, currency: record.currency, notes: record.notes
    }, inspection: inspection ? {
      id: inspection.id, number: inspection.number, sampleReference: inspection.sampleReference, findings: clone<SupplierFindings>(inspection.findings), overallPass: inspection.overallPass, photos: inspection.photos.map(({ photo }) => ({
        id: photo.id, filename: photo.filename, contentType: photo.contentType, byteSize: photo.byteSize, width: photo.width!, height: photo.height!, sha256: photo.sha256!
      }))
    } : null
  };
}
export function createSupplierService(configuration: {
  database: PrismaClient;
  now?: () => Date;
}) {
  const { database } = configuration;
  const clock = configuration.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime()))
      throw new WorkspaceAccessError(400, "A valid server time is required.");
    return at;
  }
  return {
    async options(actor: WorkspaceActor, workspaceId: string, input: {
      productId?: string;
      variantId?: string;
      printApprovalId?: string;
    } = {}): Promise<SupplierOptions> {
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", async (transaction, access) => {
        const variants = await transaction.productVariant.findMany({
          where: {
            workspaceId, status: { not: "archived" }, product: { type: "physical" }, ...(input.productId ? { productId: supplierUuid(input.productId, "productId") } : {})
          }, include: { product: { select: { id: true, name: true, type: true, sourceArtworkId: true } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100
        });
        let selectedVariant = variants.find((variant) => variant.id === input.variantId);
        if (input.variantId && !selectedVariant) {
          const selected = await transaction.productVariant.findFirst({
            where: {
              id: supplierUuid(input.variantId, "variantId"), workspaceId, ...(input.productId ? { productId: input.productId } : {})
            }, include: { product: { select: { id: true, name: true, type: true, sourceArtworkId: true } } }
          });
          if (!selected)
            throw new SupplierValidationError("variantId", "Choose a variant in this product and workspace.", 404);
          selectedVariant = selected;
          if (selected.product.type === "physical")
            variants.unshift(selected);
        }
        let artworkId = selectedVariant?.product.sourceArtworkId;
        if (!artworkId && input.productId) {
          const selectedProduct = await transaction.product.findFirst({ where: { id: input.productId, workspaceId }, select: { sourceArtworkId: true } });
          if (!selectedProduct)
            throw new SupplierValidationError("productId", "Choose a product in this workspace.", 404);
          artworkId = selectedProduct.sourceArtworkId;
        }
        const prints = await transaction.printApproval.findMany({
          where: {
            workspaceId, ...(artworkId ? { revision: { artworkId } } : {})
          }, include: printInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100
        });
        if (input.printApprovalId) {
          const selectedPrint = await transaction.printApproval.findFirst({
            where: { id: supplierUuid(input.printApprovalId, "printApprovalId"), workspaceId, ...(artworkId ? { revision: { artworkId } } : {}) },
            include: printInclude,
          });
          if (!selectedPrint)
            throw new SupplierValidationError("printApprovalId", "Choose an approved print belonging to this variant's source artwork.");
          try { checkedPrint(selectedPrint); }
          catch { throw new SupplierValidationError("printApprovalId", "The selected print no longer has a valid exact full-file approval and passing preflight."); }
          if (!prints.some((print) => print.id === selectedPrint.id))
            prints.unshift(selectedPrint);
        }
        return {
          access, variants: variants.map((variant) => ({
            id: variant.id, sku: variant.sku, productId: variant.productId, productName: variant.product.name, artworkId: variant.product.sourceArtworkId, size: variant.size, frame: variant.frame, finish: variant.finish
          })), prints: prints.flatMap((print) => {
            try {
              const checked = checkedPrint(print);
              return [{
                  id: print.id, approvalId: print.id, title: print.revision.title, artworkId: print.revision.artworkId, preparationId: print.revision.preparationId, revision: print.revision.number, width: print.render.outputWidth!, height: print.render.outputHeight!, widthMm: checked.widthMm, heightMm: checked.heightMm, format: checked.format
                }];
            }
            catch {
              return [];
            }
          }), approvers: await listApprovalApprovers(transaction, access)
        };
      });
    },
    async listOptions(actor: WorkspaceActor, workspaceId: string, input: {
      optionId?: string;
    } = {}) {
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", async (transaction, access) => {
        const total = await transaction.supplierOption.count({ where: { workspaceId } });
        const records = await transaction.supplierOption.findMany({
          where: { workspaceId }, include: optionInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100
        });
        if (input.optionId && !records.some((option) => option.id === input.optionId)) {
          const selectedOption = await transaction.supplierOption.findFirst({
            where: { id: supplierUuid(input.optionId, "optionId"), workspaceId }, include: optionInclude
          });
          if (!selectedOption)
            throw new SupplierValidationError("optionId", "Choose a supplier option in this workspace.", 404);
          records.unshift(selectedOption);
        }
        return { access, total, records: records.map(optionRecord) };
      });
    },
    async getOption(actor: WorkspaceActor, workspaceId: string, optionId: string): Promise<SupplierOptionDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", (transaction, access) => optionDetail(transaction, access, optionId));
    },
    async createOption(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<SupplierOptionDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        const input = supplierOptionInput(value, person, at);
        const requestKey = input.requestKey ?? randomUUID();
        const fingerprint = supplierHash({ ...input, requestKey: undefined });
        const existing = await transaction.supplierOption.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) {
          if (existing.requestFingerprint !== fingerprint || existing.creatorId !== actor.id)
            throw new SupplierValidationError("form", "This request key belongs to another supplier option.", 409);
          return optionDetail(transaction, access, existing.id);
        }
        const nameKey = input.supplierName.normalize("NFKC").toLowerCase();
        let supplier = await transaction.supplier.findUnique({ where: { workspaceId_nameKey: { workspaceId, nameKey } } });
        if (supplier && input.supplierWebsite && supplier.website !== input.supplierWebsite)
          throw new SupplierValidationError("supplierWebsite", "This named supplier already has another recorded website. Use the retained identity or a distinct supplier name.");
        if (!supplier)
          supplier = await transaction.supplier.create({
            data: {
              workspaceId, name: input.supplierName, nameKey, website: input.supplierWebsite, creatorId: person.id, createdAt: at
            }
          });
        const option = await transaction.supplierOption.create({
          data: {
            supplierId: supplier.id, workspaceId, name: input.name, reference: input.reference, variant: input.variant, requirements: input.requirements, costs: input.costs, markets: input.markets, terms: input.terms, provenance: input.provenance, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at
          }
        });
        await supplierEvent(transaction, workspaceId, option.id, person, "option_created", { source: input.provenance.kind }, at);
        return optionDetail(transaction, access, option.id);
      });
    },
    async withdrawOption(actor: WorkspaceActor, workspaceId: string, optionId: string, value: unknown): Promise<SupplierOptionDetail> {
      const input = supplierFields(value, ["reason"]);
      const reason = supplierText(input.reason, "reason", 2000);
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const row = await option(transaction, workspaceId, optionId);
        if (row.withdrawnAt)
          return optionDetail(transaction, access, optionId);
        await assertImpactReviewRequired(transaction, workspaceId, { sourceKind: "supplier_option", sourceId: optionId, operation: "withdraw" });
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        await transaction.supplierOption.update({
          where: { id: optionId }, data: {
            withdrawnAt: at, withdrawalReason: reason, withdrawnById: person.id, withdrawnByName: person.name
          }
        });
        await supersedeSupplierApprovalsInTransaction(transaction, access, actor, optionId, at);
        await supplierEvent(transaction, workspaceId, optionId, person, "option_withdrawn", { reason }, at);
        return optionDetail(transaction, access, optionId);
      });
    },
    async createSample(actor: WorkspaceActor, workspaceId: string, optionId: string, value: unknown): Promise<SupplierSampleDetail> {
      const input = supplierFields(value, ["variantId", "printApprovalId", "market", "plannedCostMinor", "currency", "notes", "requestKey"]);
      const variantId = supplierUuid(input.variantId, "variantId");
      const printApprovalId = supplierUuid(input.printApprovalId, "printApprovalId");
      const market = normalizeMarket(input.market);
      const plannedCostMinor = supplierInteger(input.plannedCostMinor, "plannedCostMinor");
      const currency = supplierCurrency(input.currency);
      const notes = input.notes === undefined || input.notes === "" ? null : supplierText(input.notes, "notes", 4000);
      const requestKey = input.requestKey === undefined ? randomUUID() : supplierUuid(input.requestKey, "requestKey");
      const fingerprint = supplierHash({ optionId, variantId, printApprovalId, market, plannedCostMinor, currency, notes });
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const existing = await transaction.supplierSample.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) {
          if (existing.requestFingerprint !== fingerprint || existing.creatorId !== actor.id)
            throw new SupplierValidationError("form", "This request key belongs to another sample.", 409);
          return sampleDetail(transaction, access, optionId, existing.id);
        }
        const selectedOption = optionRecord(await option(transaction, workspaceId, optionId));
        if (selectedOption.costs.currency !== currency)
          throw new SupplierValidationError("currency", "Use the option's recorded currency for its exact sample spend.");
        const selectedVariant = await transaction.productVariant.findFirst({ where: { id: variantId, workspaceId }, select: { productId: true } });
        if (selectedVariant) await assertProductActiveForNewWork(transaction, workspaceId, selectedVariant.productId);
        if (!selectedVariant)
          throw new SupplierValidationError("variantId", "Choose a physical variant in this workspace.");
        const checked = await productionEligibilityInTransaction(transaction, access, selectedVariant.productId, variantId, { market, candidate: { optionId, printApprovalId } });
        if (checked.digital)
          throw new SupplierValidationError("variantId", "Digital products do not require a physical supplier sample.");
        const failure = checked.blockers.find((item) => item.code !== "missing_mapping" && item.code !== "missing_signoff");
        if (failure)
          throw new SupplierValidationError(failure.code === "unsupported_market" ? "market" : "optionId", failure.message);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        const sample = await transaction.supplierSample.create({
          data: {
            optionId, workspaceId, variantId, productId: selectedVariant.productId, printApprovalId, market, plannedCostMinor, currency, notes, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at
          }
        });
        await supplierEvent(transaction, workspaceId, optionId, person, "sample_recorded", { market, plannedCostMinor, currency }, at, sample.id);
        return sampleDetail(transaction, access, optionId, sample.id);
      });
    },
    async getSample(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string): Promise<SupplierSampleDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", (transaction, access) => sampleDetail(transaction, access, optionId, sampleId));
    },
    async requestSpendApproval(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, value: unknown) {
      const input = supplierFields(value, ["approverId", "dueDate", "changeSummary"]);
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const row = await option(transaction, workspaceId, optionId);
        const source = await sample(transaction, workspaceId, optionId, sampleId);
        return requestSupplierApprovalInTransaction(transaction, access, actor, {
          sampleId, snapshot: approvalSnapshot("supplier_spend", row, source), approverId: input.approverId, dueDate: input.dueDate, changeSummary: input.changeSummary
        }, now());
      });
    },
    async recordInspection(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, value: unknown): Promise<SupplierSampleDetail> {
      const input = supplierFields(value, ["sampleReference", "findings", "photoIds", "requestKey"]);
      const requestKey = input.requestKey === undefined ? null : supplierUuid(input.requestKey, "requestKey");
      const sampleReference = supplierText(input.sampleReference, "sampleReference", 240);
      if (!Array.isArray(input.photoIds) || input.photoIds.length < 1 || input.photoIds.length > 20)
        throw new SupplierValidationError("photoIds", "Select between one and twenty completed private sample photos.");
      const photoIds = [...new Set(input.photoIds.map((id) => supplierUuid(id, "photoIds")))];
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const row = await option(transaction, workspaceId, optionId);
        const current = await sample(transaction, workspaceId, optionId, sampleId);
        const result = normalizeFindings(input.findings, clone<SupplierVariantTerms>(row.variant).frame.toLowerCase() === "unframed");
        const photos = await transaction.supplierSamplePhoto.findMany({ where: { id: { in: photoIds }, optionId, sampleId, workspaceId, status: "completed" } });
        if (photos.length !== photoIds.length)
          throw new SupplierValidationError("photoIds", "Select completed photos from this exact sample.");
        const fingerprint = supplierHash({ sampleReference, findings: result.findings, photoIds });
        const repeated = requestKey ? await transaction.supplierInspection.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } }) : null;
        if (repeated && (repeated.sampleId !== sampleId || repeated.actorId !== actor.id || repeated.fingerprint !== fingerprint))
          throw new SupplierValidationError("form", "This request key belongs to another inspection.", 409);
        const latest = current.inspections[0];
        if (repeated || latest?.fingerprint === fingerprint)
          return sampleDetail(transaction, access, optionId, sampleId);
        await assertSupplierSampleEditable(transaction, access, optionId, sampleId);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        const inspection = await transaction.supplierInspection.create({
          data: {
            sampleId, optionId, workspaceId, number: current.currentInspection + 1, sampleReference, findings: result.findings, overallPass: result.overallPass, fingerprint, requestKey: requestKey ?? randomUUID(), actorId: person.id, actorName: person.name, createdAt: at
          }
        });
        for (let position = 0; position < photoIds.length; position++)
          await transaction.supplierInspectionPhoto.create({
            data: {
              inspectionId: inspection.id, sampleId, optionId, workspaceId, photoId: photoIds[position], position: position + 1
            }
          });
        await transaction.supplierSample.update({ where: { id: sampleId }, data: { currentInspection: inspection.number } });
        await supplierEvent(transaction, workspaceId, optionId, person, "inspection_recorded", { inspectionId: inspection.id, number: inspection.number, overallPass: result.overallPass }, at, sampleId);
        return sampleDetail(transaction, access, optionId, sampleId);
      });
    },
    async requestQualityApproval(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, value: unknown) {
      const input = supplierFields(value, ["inspectionRevision", "approverId", "dueDate", "changeSummary"]);
      const revision = supplierInteger(input.inspectionRevision, "inspectionRevision", 2147483647, 1);
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const row = await option(transaction, workspaceId, optionId);
        const source = await sample(transaction, workspaceId, optionId, sampleId);
        const inspection = source.inspections.find((inspection) => inspection.number === revision);
        if (!inspection || source.currentInspection !== revision)
          throw new WorkspaceAccessError(409, "Request review for the latest exact recorded inspection.");
        return requestSupplierApprovalInTransaction(transaction, access, actor, {
          sampleId, inspectionId: inspection.id, snapshot: approvalSnapshot("supplier_quality", row, source, inspection.id), approverId: input.approverId, dueDate: input.dueDate, changeSummary: input.changeSummary
        }, now());
      });
    },
    async productionEligibility(actor: WorkspaceActor, workspaceId: string, productId: string, variantId: string, value: unknown): Promise<ProductionEligibility> {
      const input = supplierFields(value, ["market", "candidate"]);
      const candidate = input.candidate === undefined ? undefined : supplierFields(input.candidate, ["optionId", "printApprovalId"]);
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", (transaction, access) => productionEligibilityInTransaction(transaction, access, productId, variantId, {
        market: normalizeMarket(input.market), ...(candidate ? {
          candidate: {
            optionId: supplierUuid(candidate.optionId, "optionId"), printApprovalId: supplierUuid(candidate.printApprovalId, "printApprovalId")
          }
        } : {})
      }));
    },
    async getVariantMapping(actor: WorkspaceActor, workspaceId: string, productId: string, variantId: string, value: unknown) {
      const input = supplierFields(value, ["market"]);
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:read", (transaction, access) => mappingDetail(transaction, access, productId, variantId, normalizeMarket(input.market)));
    },
    async mapVariant(actor: WorkspaceActor, workspaceId: string, productId: string, variantId: string, value: unknown) {
      const input = supplierFields(value, ["market", "optionId", "printApprovalId"]);
      const market = normalizeMarket(input.market);
      const optionId = supplierUuid(input.optionId, "optionId");
      const printApprovalId = supplierUuid(input.printApprovalId, "printApprovalId");
      return withWorkspaceAccess(database, actor, workspaceId, "suppliers:edit", async (transaction, access) => {
        const checked = await productionEligibilityInTransaction(transaction, access, productId, variantId, { market, candidate: { optionId, printApprovalId } });
        if (checked.digital)
          throw new SupplierValidationError("variantId", "Digital variants do not require physical supplier mappings.");
        const failure = checked.blockers.find((item) => item.code !== "missing_mapping" && item.code !== "missing_signoff");
        if (failure)
          throw new SupplierValidationError(failure.code === "unsupported_market" ? "market" : failure.code === "unapproved_print" ? "printApprovalId" : "optionId", failure.message);
        const existing = await transaction.supplierVariantMapping.findFirst({ where: { variantId, workspaceId, market }, orderBy: { number: "desc" } });
        if (existing && existing.optionId === optionId && existing.printApprovalId === printApprovalId)
          return mappingDetail(transaction, access, productId, variantId, market);
        await assertProductActiveForNewWork(transaction, workspaceId, productId);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        const mapping = await transaction.supplierVariantMapping.create({
          data: {
            variantId, productId, workspaceId, market, number: (existing?.number ?? 0) + 1, optionId, printApprovalId, actorId: person.id, actorName: person.name, createdAt: at
          }
        });
        await supplierEvent(transaction, workspaceId, optionId, person, "variant_mapped", { variantId, market, printApprovalId, number: mapping.number }, at, null, mapping.id);
        return mappingDetail(transaction, access, productId, variantId, market);
      });
    }
  };
}
