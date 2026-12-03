import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor, type WorkspaceAccess } from "@/lib/workspaces/access";
import { workspaceMembershipAuditGeneration } from "@/lib/workspaces/membership-generation";
import { buyerProofFields, buyerProofText, buyerProofUuid, BuyerProofError, type BuyerProofDetail } from "./policy";

export type ProofViewers = {
  people: { id: string; name: string }[];
  grants: { id: string; userId: string; userName: string; expiresAt: Date; revokedAt: Date | null; active: boolean; grantedByName: string; createdAt: Date }[];
};
export type ProofDeskRow = { lineId: string; sourceId: string; title: string; dueDate: Date | null; assigneeId: string; assigneeName: string; status: string; nextAction: string; href: string; grantId: string; updatedAt: Date; scopeBinding: { grantId: string; membershipCreatedAt: string; membershipAuditId: string | null; expiresAt: string } };
export async function proofViewGrantsAvailable(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.buyer_proof_view_grants') IS NOT NULL AS present`;
  return rows[0]?.present === true;
}
export async function proofMembershipAuditId(tx: Prisma.TransactionClient, workspaceId: string, userId: string) {
  // The persisted field binds an accepted-audit generation, not timestamp order.
  return workspaceMembershipAuditGeneration(tx, workspaceId, userId);
}
async function proofLine(tx: Prisma.TransactionClient, workspaceId: string, lineId: string) {
  const line = await tx.etsyOrderTransaction.findFirst({
    where: { id: buyerProofUuid(lineId, "order line"), workspaceId },
    select: { id: true, sku: true, buyerProofState: { select: { id: true, currentVersionId: true } } },
  });
  if (!line?.buyerProofState?.currentVersionId) throw new WorkspaceAccessError(404, "An existing proof is required for this exact workspace and order line.");
  return line;
}

/** A proof preview is a narrower permission than managing buyer/order evidence.
 * A replaced membership never revives a grant issued to an earlier membership. */
export async function requireProofPreviewAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, lineId: string, at = new Date()) {
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId);
  if (access.role === "owner") return { access, actor: person, grant: null };
  if (access.role !== "operator" || !await proofViewGrantsAvailable(tx)) throw new WorkspaceAccessError(403, "The merchant must explicitly grant preview access to this exact proof.");
  await assertHandoverConnectionOpen(tx, workspaceId);
  const membership = await tx.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId: person.id } } });
  if (!membership || membership.role !== "operator") throw new WorkspaceAccessError(403, "Current workspace Operator access is required.");
  const membershipAuditId = await proofMembershipAuditId(tx, workspaceId, person.id);
  const grant = await tx.buyerProofViewGrant.findFirst({
    where: { workspaceId, lineId: buyerProofUuid(lineId, "order line"), userId: person.id, revokedAt: null, expiresAt: { gt: at }, membershipCreatedAt: membership.createdAt, membershipAuditId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!grant) throw new WorkspaceAccessError(403, "The merchant must explicitly grant preview access to this exact proof.");
  await proofLine(tx, workspaceId, lineId);
  return { access, actor: person, grant };
}

export async function proofViewersInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, lineId: string, at = new Date()): Promise<ProofViewers> {
  if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner can manage proof viewers.");
  await proofLine(tx, access.id, lineId);
  if (!await proofViewGrantsAvailable(tx)) return { people: [], grants: [] };
  const people = await tx.user.findMany({ where: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  const memberships = await tx.workspaceMembership.findMany({ where: { workspaceId: access.id, role: "operator" }, select: { userId: true, createdAt: true } });
  const grants = await tx.buyerProofViewGrant.findMany({ where: { workspaceId: access.id, lineId }, include: { user: { select: { name: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const auditIds = new Map<string, string | null>(); for (const person of people) auditIds.set(person.id, await proofMembershipAuditId(tx, access.id, person.id));
  return { people, grants: grants.map((grant) => ({ id: grant.id, userId: grant.userId, userName: grant.user.name, expiresAt: grant.expiresAt, revokedAt: grant.revokedAt, active: !grant.revokedAt && grant.expiresAt > at && people.some((person) => person.id === grant.userId) && memberships.some((member) => member.userId === grant.userId && member.createdAt.getTime() === grant.membershipCreatedAt.getTime()) && auditIds.get(grant.userId) === grant.membershipAuditId, grantedByName: grant.grantedByName, createdAt: grant.createdAt })) };
}

export async function grantProofViewInTransaction(tx: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, lineId: string, value: unknown, at = new Date()) {
  if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner can grant proof preview access.");
  await assertHandoverConnectionOpen(tx, access.id);
  const input = buyerProofFields(value, ["userId", "expiresAt", "reason", "confirmed", "requestKey"]), userId = buyerProofText(input.userId, "Operator", 200), requestKey = buyerProofUuid(input.requestKey, "request key"), reason = buyerProofText(input.reason, "access reference", 2000), expiresAt = new Date(String(input.expiresAt));
  if (input.confirmed !== true || !Number.isFinite(expiresAt.getTime()) || expiresAt <= at || expiresAt.getTime() > at.getTime() + 31 * 86_400_000) throw new BuyerProofError("expiresAt", "Confirm a preview-only grant expiring within 31 days.");
  await proofLine(tx, access.id, lineId);
  const prior = await tx.buyerProofViewGrant.findUnique({ where: { workspaceId_requestKey: { workspaceId: access.id, requestKey } } });
  if (prior) {
    if (prior.lineId !== lineId || prior.userId !== userId || prior.expiresAt.getTime() !== expiresAt.getTime() || prior.reason !== reason) throw new BuyerProofError("requestKey", "This retry belongs to another proof viewer grant.", 409);
    return proofViewersInTransaction(tx, access, lineId, at);
  }
  const member = await tx.workspaceMembership.findFirst({ where: { workspaceId: access.id, userId, role: "operator", user: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] } } } });
  if (!member) throw new BuyerProofError("userId", "Choose a current verified workspace Operator.");
  const person = await getVerifiedWorkspaceActor(tx, actor);
  const replaced = await tx.buyerProofViewGrant.findMany({ where: { workspaceId: access.id, lineId, userId, revokedAt: null }, select: { id: true } });
  if (replaced.length) {
    await tx.buyerProofViewGrant.updateMany({ where: { id: { in: replaced.map((grant) => grant.id) } }, data: { revokedAt: at, revokedById: person.id } });
    for (const grant of replaced) await appendGovernanceAudit(tx, { workspaceId: access.id, actor: person, action: "proof_view_replaced", subjectType: "proof_view_grant", subjectId: grant.id, version: lineId, outcome: "confirmed", at });
  }
  const grant = await tx.buyerProofViewGrant.create({ data: { workspaceId: access.id, lineId, userId, membershipCreatedAt: member.createdAt, membershipAuditId: await proofMembershipAuditId(tx, access.id, userId), expiresAt, reason, requestKey, grantedById: person.id, grantedByName: person.name, createdAt: at } });
  await appendGovernanceAudit(tx, { workspaceId: access.id, actor: person, action: "proof_view_granted", subjectType: "proof_view_grant", subjectId: grant.id, version: lineId, outcome: "confirmed", requestKey, at });
  return proofViewersInTransaction(tx, access, lineId, at);
}

export async function revokeProofViewInTransaction(tx: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, lineId: string, grantId: string, value: unknown, at = new Date()) {
  if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner can revoke proof preview access.");
  const input = buyerProofFields(value, ["reason", "requestKey"]), requestKey = buyerProofUuid(input.requestKey, "request key");
  buyerProofText(input.reason, "revocation reason", 2000);
  const grant = await tx.buyerProofViewGrant.findFirst({ where: { id: buyerProofUuid(grantId, "viewer grant"), workspaceId: access.id, lineId } });
  if (!grant) throw new WorkspaceAccessError(404, "Proof viewer grant not found in this exact workspace and line.");
  if (!grant.revokedAt) {
    const person = await getVerifiedWorkspaceActor(tx, actor);
    await tx.buyerProofViewGrant.update({ where: { id: grant.id }, data: { revokedAt: at, revokedById: person.id } });
    await appendGovernanceAudit(tx, { workspaceId: access.id, actor: person, action: "proof_view_revoked", subjectType: "proof_view_grant", subjectId: grant.id, version: lineId, outcome: "confirmed", requestKey, at });
  }
  return proofViewersInTransaction(tx, access, lineId, at);
}

/** Delegate DTO intentionally contains no raw buyer wording, order identity,
 * production reference/checksum, share links, decision comments or tokens. */
export async function proofPreviewDetailInTransaction(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, lineId: string, at = new Date()): Promise<BuyerProofDetail> {
  const scope = await requireProofPreviewAccess(tx, actor, workspaceId, lineId, at);
  if (!scope.grant) throw new WorkspaceAccessError(403, "Use the owner's full proof view.");
  const line = await tx.etsyOrderTransaction.findFirstOrThrow({ where: { id: lineId, workspaceId }, select: { sku: true, receipt: { select: { order: { select: { status: true } } } }, buyerProofState: { select: { currentVersionId: true, correctionRequired: true, versions: { select: { id: true, number: true, createdAt: true, previewRender: { select: { id: true, status: true, outputWidth: true, outputHeight: true } }, decision: { select: { decision: true } } }, orderBy: { number: "desc" } } } } } });
  const state = line.buyerProofState!, current = state.versions.find((version) => version.id === state.currentVersionId);
  const cancelled = line.receipt.order.status === "cancelled", status = cancelled ? "cancelled" : state.correctionRequired ? "correction_required" : current?.decision?.decision ?? (current?.previewRender.status === "completed" ? "ready_to_inspect" : current?.previewRender.status === "failed" ? "render_failed" : "rendering");
  return { access: scope.access, readOnly: true, viewGrant: { id: scope.grant.id, expiresAt: scope.grant.expiresAt }, orderId: "", lineId, transactionId: "", receiptId: "", shopName: "", sku: line.sku, quantity: 0, cancelled, currentVersion: current?.number ?? null, currentVersionId: current?.id ?? null, status, nextAction: "Inspect the permitted preview. The buyer must make any proof decision through their own private proof link.", correctionRequired: state.correctionRequired, revisionCount: 0, revisionAllowance: 0, reminderHours: 0, currentWording: "", eligibleToGenerate: false, generationBlocker: "This grant permits viewing previews only.", history: [], versions: state.versions.map((version) => ({ id: version.id, number: version.number, inputFingerprint: "", wording: "", policyVersionId: "", createdAt: version.createdAt, requesterName: "", revisionReason: "", current: version.id === state.currentVersionId, status: version.decision?.decision ?? (version.previewRender.status === "completed" ? "ready_to_inspect" : version.previewRender.status), nextAction: "Preview inspection only", production: { id: "", status: "restricted", error: null, checksum: null, width: null, height: null }, preview: { id: version.previewRender.id, status: version.previewRender.status, error: null, checksum: null, width: version.previewRender.outputWidth, height: version.previewRender.outputHeight }, decision: null, links: [], reminder: null })) };
}

export async function visibleProofDeskRows(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, at = new Date()): Promise<ProofDeskRow[]> {
  if (!await proofViewGrantsAvailable(tx)) return [];
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId);
  if (access.role !== "operator") return [];
  try { await assertHandoverConnectionOpen(tx, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError) return []; throw error; }
  const membership = await tx.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId: person.id } } });
  if (!membership) return [];
  const membershipAuditId = await proofMembershipAuditId(tx, workspaceId, person.id);
  const grants = await tx.buyerProofViewGrant.findMany({ where: { workspaceId, userId: person.id, revokedAt: null, expiresAt: { gt: at }, membershipCreatedAt: membership.createdAt, membershipAuditId }, select: { id: true, lineId: true, membershipCreatedAt: true, membershipAuditId: true, expiresAt: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const rows: ProofDeskRow[] = [];
  for (const grant of grants) {
    if (rows.some((row) => row.lineId === grant.lineId)) continue;
    const line = await tx.etsyOrderTransaction.findFirst({ where: { id: grant.lineId, workspaceId }, select: { sku: true, receipt: { select: { order: { select: { status: true } } } }, buyerProofState: { select: { currentVersionId: true, correctionRequired: true, updatedAt: true, versions: { select: { id: true, number: true, createdAt: true, previewRender: { select: { status: true, updatedAt: true } }, decision: { select: { decision: true, createdAt: true } }, reminder: { select: { dueAt: true } } } } } } } });
    const state = line?.buyerProofState, current = state?.versions.find((version) => version.id === state.currentVersionId);
    if (!line || !current) continue;
    const status = line.receipt.order.status === "cancelled" ? "cancelled" : state?.correctionRequired ? "correction_required" : current.decision?.decision ?? (current.previewRender.status === "completed" ? "ready_to_inspect" : current.previewRender.status);
    rows.push({ lineId: grant.lineId, sourceId: grant.lineId, title: `Proof preview: ${line.sku ?? "SKU not mapped"}`, dueDate: current.reminder?.dueAt ?? null, assigneeId: person.id, assigneeName: person.name, status, nextAction: status === "approved" || status === "cancelled" ? "Inspect retained proof evidence only" : "Inspect the preview; refer any required buyer decision to the merchant", href: `/workspaces/${workspaceId}/proofs/${grant.lineId}`, grantId: grant.id, updatedAt: new Date(Math.max(grant.createdAt.getTime(), state!.updatedAt.getTime(), current.createdAt.getTime(), current.previewRender.updatedAt.getTime(), current.decision?.createdAt.getTime() ?? 0)), scopeBinding: { grantId: grant.id, membershipCreatedAt: grant.membershipCreatedAt.toISOString(), membershipAuditId: grant.membershipAuditId, expiresAt: grant.expiresAt.toISOString() } });
  }
  return rows;
}
