import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { allowedImpactOperations, buildImpactGraph, impactHash, impactJson, impactPermission, impactSource } from "./data";
import { applyCatalogueImpactInTransaction } from "./effects";
import { CatalogueImpactError, IMPACT_OPERATIONS, IMPACT_SOURCE_KINDS, type CatalogueImpactDetail, type ImpactGraph, type ImpactInput, type ImpactSourceKind } from "./policy";

const include = { effects: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] } };
type StoredPreview = Prisma.CatalogueImpactPreviewGetPayload<{ include: typeof include }>;
function fields(value: unknown, allowed: readonly string[]) { if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new CatalogueImpactError("form", "Provide only supported impact review fields."); return value as Record<string, unknown>; }
function id(value: unknown, field: string) { if (typeof value !== "string" || !value || value.length > 200 || /[\u0000-\u0020\u007f]/u.test(value)) throw new CatalogueImpactError(field, `Choose a valid ${field}.`); return value; }
function uuid(value: unknown, field: string) { const parsed = id(value, field); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(parsed)) throw new CatalogueImpactError(field, `Choose a valid ${field}.`); return parsed; }
function kind(value: unknown): ImpactSourceKind { if (!(IMPACT_SOURCE_KINDS as readonly unknown[]).includes(value)) throw new CatalogueImpactError("sourceKind", "Choose a supported exact source."); return value as ImpactSourceKind; }
function parse(value: unknown) { const input = fields(value, ["sourceKind", "sourceId", "operation", "replacementId", "reason", "requestKey"]); if (!(IMPACT_OPERATIONS as readonly unknown[]).includes(input.operation)) throw new CatalogueImpactError("operation", "Choose a supported catalogue operation."); const reason = input.reason === undefined || input.reason === null || input.reason === "" ? null : typeof input.reason === "string" ? input.reason.trim().normalize("NFC") : null; if (input.reason !== undefined && input.reason !== null && typeof input.reason !== "string" || reason && (reason.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(reason))) throw new CatalogueImpactError("reason", "Use a non-sensitive change reason of at most 2,000 characters."); if (input.operation === "withdraw" && !reason) throw new CatalogueImpactError("reason", "Record why this supplier option is being withdrawn."); return { ...input, reason, sourceKind: kind(input.sourceKind), sourceId: id(input.sourceId, "sourceId"), operation: input.operation as ImpactInput["operation"], replacementId: input.replacementId === undefined || input.replacementId === null || input.replacementId === "" ? null : id(input.replacementId, "replacementId"), requestKey: uuid(input.requestKey, "requestKey") }; }

export function createCatalogueImpactService(configuration: { database: PrismaClient; storage?: ArtworkStorage; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new CatalogueImpactError("time", "Use a valid server time."); return at; }
  async function selected(tx: Prisma.TransactionClient, wid: string, previewId: string) { const row = await tx.catalogueImpactPreview.findFirst({ where: { id: uuid(previewId, "previewId"), workspaceId: wid }, include }); if (!row) throw new WorkspaceAccessError(404, "Impact preview not found in this workspace."); return row; }
  function detail(access: WorkspaceAccess, row: StoredPreview, viewerId = row.actorId): CatalogueImpactDetail {
    const graph = row.snapshot as unknown as ImpactGraph, { fingerprint, ...content } = graph;
    if (fingerprint !== row.fingerprint || impactHash(content) !== fingerprint) throw new WorkspaceAccessError(503, "This impact review failed its saved integrity check.");
    const references = graph.references.map((reference, index) => access.role !== "owner" && ["order", "handover"].includes(reference.kind) ? { ...reference, id: `protected-${index}`, title: "Protected historical file reference", href: graph.source.href, reason: "An order or authorised handover retains this exact version. The workspace owner can review the protected record.", fingerprint: impactHash(reference.fingerprint), listingId: undefined } : reference);
    return { access, preview: { ...graph, references, id: row.id, workspaceId: row.workspaceId, status: row.status, actorName: row.actorName, createdAt: row.createdAt, confirmedAt: row.confirmedAt, canConfirm: row.status === "preview" && !graph.blockers.length && viewerId === row.actorId, effects: row.effects.map((effect) => ({ id: effect.id, kind: effect.kind, sourceId: effect.sourceId, status: effect.status, jobId: effect.jobId, resultId: effect.resultId, reason: effect.reason, href: effect.href, createdAt: effect.createdAt })) } };
  }
  async function progress(tx: Prisma.TransactionClient, access: WorkspaceAccess, row: StoredPreview, viewerId = row.actorId): Promise<CatalogueImpactDetail> {
    const result = detail(access, row, viewerId);
    const state = (statuses: string[]) => statuses.some((status) => status === "failed") ? "failed" : statuses.length && statuses.every((status) => status === "completed") ? "awaiting_review" : statuses.some((status) => status === "running" || status === "completed") ? "running" : "queued";
    for (const effect of result.preview.effects) {
      if (effect.kind === "scene_replacement" && effect.resultId) {
        const revision = await tx.sceneRevision.findFirst({ where: { id: effect.resultId, workspaceId: access.id }, include: { render: { select: { status: true } }, decision: { select: { decision: true } } } });
        if (revision) effect.status = revision.decision?.decision ?? state([revision.render.status]);
      } else if (effect.kind === "print_replacement" && effect.resultId) {
        const revision = await tx.printRevision.findFirst({ where: { id: effect.resultId, workspaceId: access.id }, include: { approval: { select: { id: true } }, renders: { include: { render: { select: { status: true } } } } } });
        if (revision) effect.status = revision.approval ? "approved" : state(revision.renders.map((link) => link.render.status));
      } else if (effect.resultId && ["scene_selection", "print_approval_needed", "supplier_remapping"].includes(effect.kind)) {
        const task = await tx.workspaceTask.findFirst({ where: { id: effect.resultId, workspaceId: access.id }, select: { status: true } });
        if (task?.status === "completed") effect.status = "task_completed";
      }
    }
    return result;
  }
  return {
    options(actor: WorkspaceActor, workspaceId: string, sourceKind: ImpactSourceKind, sourceId: string) {
      const parsedKind = kind(sourceKind), parsedId = id(sourceId, "sourceId");
      return withWorkspaceAccess(database, actor, workspaceId, impactPermission(parsedKind), async (tx, access) => {
        const { source } = await impactSource(tx, workspaceId, parsedKind, parsedId);
        const ids = parsedKind === "artwork_version" ? (await tx.artworkVersion.findMany({ where: { workspaceId, artworkId: source.parentId, id: { not: source.id } }, orderBy: [{ number: "desc" }], select: { id: true } })).map((row) => row.id) : parsedKind === "template_version" ? (await tx.mockupTemplateVersion.findMany({ where: { workspaceId, id: { not: source.id }, template: { archivedAt: null } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true } })).map((row) => row.id) : [];
        const replacements = [];
        for (const candidate of ids) replacements.push((await impactSource(tx, workspaceId, parsedKind, candidate)).source);
        return { access, source, operations: allowedImpactOperations(parsedKind), replacements };
      });
    },
    preview(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<CatalogueImpactDetail> {
      const input = parse(value), requestFingerprint = impactHash({ sourceKind: input.sourceKind, sourceId: input.sourceId, operation: input.operation, replacementId: input.replacementId, reason: input.reason });
      return withWorkspaceAccess(database, actor, workspaceId, impactPermission(input.sourceKind), async (tx, access) => {
        const previous = await tx.catalogueImpactPreview.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: input.requestKey } }, include });
        if (previous) { if (previous.actorId !== actor.id || previous.requestFingerprint !== requestFingerprint) throw new CatalogueImpactError("requestKey", "This preview key belongs to another exact impact request.", 409); return detail(access, previous); }
        const graph = await buildImpactGraph(tx, workspaceId, input), person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        const row = await tx.catalogueImpactPreview.create({ data: { id: randomUUID(), workspaceId, sourceKind: input.sourceKind, sourceId: input.sourceId, operation: input.operation, replacementId: input.replacementId, snapshot: impactJson(graph), fingerprint: graph.fingerprint, requestKey: input.requestKey, requestFingerprint, actorId: person.id, actorName: person.name, createdAt: at }, include });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "catalogue_impact_previewed", subjectType: "catalogue_impact", subjectId: row.id, version: graph.fingerprint, outcome: "requested", at });
        return detail(access, row);
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, previewId: string) { return withWorkspaceAccess(database, actor, workspaceId, "read", async (tx, access) => { const row = await selected(tx, workspaceId, previewId); assertWorkspacePermission(access, impactPermission(row.sourceKind as ImpactSourceKind)); return progress(tx, access, row, actor.id); }); },
    async confirm(actor: WorkspaceActor, workspaceId: string, previewId: string, value: unknown): Promise<CatalogueImpactDetail> {
      const input = fields(value, ["fingerprint", "requestKey", "confirmed"]), requestKey = uuid(input.requestKey, "requestKey");
      if (input.confirmed !== true) throw new CatalogueImpactError("confirmed", "Explicitly confirm this exact source, replacement and dependency preview.");
      const result = await withWorkspaceAccess(database, actor, workspaceId, "read", async (tx, access) => {
        const row = await selected(tx, workspaceId, previewId); assertWorkspacePermission(access, impactPermission(row.sourceKind as ImpactSourceKind));
        if (row.actorId !== actor.id) throw new CatalogueImpactError("actor", "Prepare your own impact preview before confirming this change.", 403);
        if (row.status === "confirmed") return { data: detail(access, row), changed: false };
        if (row.status !== "preview") throw new CatalogueImpactError("status", "This preview was cancelled. Prepare a new impact review.", 409);
        if (row.fingerprint !== input.fingerprint) throw new CatalogueImpactError("fingerprint", "Review the current saved impact before confirming.", 409, detail(access, row));
        const graph = await buildImpactGraph(tx, workspaceId, { sourceKind: row.sourceKind as ImpactSourceKind, sourceId: row.sourceId, operation: row.operation as ImpactInput["operation"], replacementId: row.replacementId, reason: (row.snapshot as unknown as ImpactGraph).reason });
        if (graph.fingerprint !== row.fingerprint) {
          const updated = await tx.catalogueImpactPreview.update({ where: { id: row.id }, data: { snapshot: impactJson(graph), fingerprint: graph.fingerprint }, include });
          return { data: detail(access, updated), changed: true };
        }
        if (graph.blockers.length) throw new CatalogueImpactError("dependencies", graph.blockers.join(" "), 409, detail(access, row));
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        await tx.$executeRaw`SELECT set_config('peppypress.catalogue_impact',${row.id},true)`;
        await applyCatalogueImpactInTransaction(tx, access, row, graph, person, at);
        const updated = await tx.catalogueImpactPreview.update({ where: { id: row.id }, data: { status: "confirmed", confirmedAt: at, confirmationKey: requestKey }, include });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "catalogue_impact_confirmed", subjectType: "catalogue_impact", subjectId: row.id, version: graph.fingerprint, outcome: "confirmed", at, requestKey });
        return { data: detail(access, updated), changed: false };
      });
      if (result.changed) throw new CatalogueImpactError("dependencies", "The source or affected work changed after preview. Review this revised impact and explicitly confirm it again; no change has been applied.", 409, result.data);
      return result.data;
    },
    cancel(actor: WorkspaceActor, workspaceId: string, previewId: string, value: unknown) {
      const input = fields(value, ["requestKey"]), requestKey = uuid(input.requestKey, "requestKey");
      return withWorkspaceAccess(database, actor, workspaceId, "read", async (tx, access) => {
        const row = await selected(tx, workspaceId, previewId); assertWorkspacePermission(access, impactPermission(row.sourceKind as ImpactSourceKind));
        if (row.actorId !== actor.id && access.role !== "owner") throw new CatalogueImpactError("actor", "Only the preview author or workspace owner can cancel it.", 403);
        if (row.status === "confirmed") throw new CatalogueImpactError("status", "This change has already been confirmed. Review its saved results.", 409);
        if (row.status === "cancelled") return detail(access, row);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        const updated = await tx.catalogueImpactPreview.update({ where: { id: row.id }, data: { status: "cancelled", cancelledAt: at }, include });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "catalogue_impact_cancelled", subjectType: "catalogue_impact", subjectId: row.id, version: row.fingerprint, outcome: "confirmed", at, requestKey });
        return detail(access, updated);
      });
    },
  };
}
