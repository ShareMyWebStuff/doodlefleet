import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AuthEmail } from "@/lib/auth/config";
import { hashInvitationToken, issueInvitationToken } from "@/lib/invitations/tokens";
import { requireIntakeAccess, ServiceDeskError, verifiedIntakeAccount, type IntakeActor } from "@/lib/service-desk/access";

export const INTAKE_STATUSES = ["new", "in_qualification", "proposal_sent", "accepted", "closed"] as const;
export type IntakeStatus = typeof INTAKE_STATUSES[number];
type Person = { id: string; name: string; email: string };
type Configuration = { database: PrismaClient; baseURL: string; sendEmail: (email: AuthEmail) => Promise<void>; now?: () => Date };
type InvitationState = { acceptedAt: Date | null; cancelledAt: Date | null; expiresAt: Date };
type InvitationStatus = "pending" | "expired" | "accepted" | "cancelled";
const personSelect = { id: true, name: true, email: true } as const;
const detailInclude = {
  workflow: { include: { assignee: { select: personSelect }, proposal: { include: { acceptance: true } } } },
  notes: { orderBy: [{ sequence: "asc" }, { id: "asc" }], select: { id: true, body: true, actorId: true, actorName: true, createdAt: true } },
  events: { orderBy: [{ sequence: "asc" }, { id: "asc" }], select: { id: true, event: true, actorId: true, actorName: true, createdAt: true, details: true } },
  engagement: { select: { id: true, workspaceId: true, createdAt: true, invitation: { select: { deliveryStatus: true, expiresAt: true, acceptedAt: true, cancelledAt: true } } } },
} as const satisfies Prisma.ShopEnquiryInclude;
type StoredDetail = Prisma.ShopEnquiryGetPayload<{ include: typeof detailInclude }>;
export type EnquiryDetail = {
  id: string; name: string; email: string; stage: string; shopUrl: string | null; message: string; supportArea: string | null; createdAt: Date;
  status: IntakeStatus; version: number; assignee: Person | null; notes: StoredDetail["notes"];
  proposal: { id: string; summary: string; merchantOwnerName: string; merchantOwnerEmail: string; sentAt: Date | null } | null;
  acceptance: { evidence: string; actorId: string; actorName: string; createdAt: Date } | null;
  closedReason: string | null;
  engagement: { id: string; workspaceId: string | null; createdAt: Date; invitation: { deliveryStatus: string; status: InvitationStatus; expiresAt: Date; acceptedAt: Date | null } | null } | null;
  events: StoredDetail["events"];
};
type IssuedInvitation = { enquiryId: string; engagementId: string; invitationId: string; email: string; merchantName: string; token: string; hash: string; actor: { id: string; name: string } };
type DeliveryResult = { engagementId: string; deliveryFailed: boolean; deliveryStatus: string };

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !allowed.includes(key))) throw new ServiceDeskError(400, "Provide only the supported fields for this action.");
  return input as Record<string, unknown>;
}
function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /\u0000/u.test(value)) throw new ServiceDeskError(400, `${label} must contain between 1 and ${max} characters.`);
  return value.trim();
}
function email(value: unknown): string {
  const clean = text(value, "Merchant owner email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(clean) || /[\u0000-\u001f\u007f]/u.test(clean)) throw new ServiceDeskError(400, "Enter a valid merchant owner email address.");
  return clean;
}
function enquiryId(value: string) {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) throw new ServiceDeskError(404, "Enquiry not found.");
}
function checkVersion(current: number, value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new ServiceDeskError(400, "Provide the enquiry version shown in your form.");
  if (current !== value) throw new ServiceDeskError(409, "This enquiry changed after you opened it. Refresh before saving again.");
}
async function lockEnquiry(transaction: Prisma.TransactionClient, id: string) {
  enquiryId(id);
  await transaction.$queryRaw`SELECT id FROM shop_enquiries WHERE id = CAST(${id} AS uuid) FOR UPDATE`;
  if (!await transaction.shopEnquiry.findUnique({ where: { id }, select: { id: true } })) throw new ServiceDeskError(404, "Enquiry not found.");
}
async function event(transaction: Prisma.TransactionClient, id: string, actor: { id: string; name: string }, name: string, details: Prisma.InputJsonObject, at: Date) {
  await transaction.enquiryEvent.create({ data: { enquiryId: id, actorId: actor.id, actorName: actor.name, event: name, details, createdAt: at } });
}

export function createServiceDeskService(config: Configuration) {
  const { database } = config;
  const clock = config.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime())) throw new ServiceDeskError(400, "A valid server date is required.");
    return at;
  }
  function invitationStatus(invitation: InvitationState): InvitationStatus {
    if (invitation.acceptedAt) return "accepted";
    if (invitation.cancelledAt) return "cancelled";
    return invitation.expiresAt.getTime() <= now().getTime() ? "expired" : "pending";
  }
  function detail(row: StoredDetail): EnquiryDetail {
    const proposal = row.workflow?.proposal;
    const accepted = proposal?.acceptance;
    const invitation = row.engagement?.invitation;
    return {
      id: row.id, name: row.name, email: row.email, stage: row.stage, shopUrl: row.shopUrl, message: row.message, supportArea: row.supportArea, createdAt: row.createdAt,
      status: row.workflow?.status as IntakeStatus ?? "new", version: row.workflow?.version ?? 1, assignee: row.workflow?.assignee ?? null,
      notes: row.notes, proposal: proposal ? { id: proposal.id, summary: proposal.summary, merchantOwnerName: proposal.merchantOwnerName, merchantOwnerEmail: proposal.merchantOwnerEmail, sentAt: proposal.sentAt } : null,
      acceptance: accepted ? { evidence: accepted.evidence, actorId: accepted.actorId, actorName: accepted.actorName, createdAt: accepted.createdAt } : null,
      closedReason: row.workflow?.closedReason ?? null,
      engagement: row.engagement ? { id: row.engagement.id, workspaceId: row.engagement.workspaceId, createdAt: row.engagement.createdAt,
        invitation: invitation ? { deliveryStatus: invitation.deliveryStatus, expiresAt: invitation.expiresAt, acceptedAt: invitation.acceptedAt, status: invitationStatus(invitation) } : null } : null,
      events: row.events,
    };
  }
  async function readDetail(transaction: Prisma.TransactionClient, id: string) {
    const row = await transaction.shopEnquiry.findUnique({ where: { id }, include: detailInclude });
    if (!row) throw new ServiceDeskError(404, "Enquiry not found.");
    return detail(row);
  }
  function withIntake<T>(actor: IntakeActor, callback: (transaction: Prisma.TransactionClient, person: Awaited<ReturnType<typeof requireIntakeAccess>>) => Promise<T>) {
    return database.$transaction(async (transaction) => {
      // CLI revocation updates this same row. Requests already in flight finish
      // before revocation commits; the next request observes the missing grant.
      await transaction.$queryRaw`SELECT user_id FROM intake_grants WHERE user_id=${actor.id} FOR SHARE`;
      const person = await requireIntakeAccess(transaction, actor);
      return callback(transaction, person);
    });
  }
  function mutate(actor: IntakeActor, id: string, input: unknown, allowed: readonly string[], callback: (transaction: Prisma.TransactionClient, person: Awaited<ReturnType<typeof requireIntakeAccess>>, workflow: Prisma.EnquiryWorkflowGetPayload<object>, data: Record<string, unknown>, at: Date) => Promise<void>) {
    return withIntake(actor, async (transaction, person) => {
      const data = fields(input, ["version", ...allowed]);
      await lockEnquiry(transaction, id);
      const workflow = await transaction.enquiryWorkflow.upsert({ where: { enquiryId: id }, create: { enquiryId: id }, update: {} });
      checkVersion(workflow.version, data.version);
      if (workflow.status === "closed") throw new ServiceDeskError(409, "This enquiry is closed.");
      const at = now();
      await callback(transaction, person, workflow, data, at);
      await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { version: { increment: 1 }, updatedAt: at } });
      return readDetail(transaction, id);
    });
  }
  async function issue(transaction: Prisma.TransactionClient, id: string, engagement: { id: string }, proposal: { merchantOwnerName: string; merchantOwnerEmail: string }, person: { id: string; name: string }, at: Date): Promise<IssuedInvitation> {
    const { token, hash } = issueInvitationToken();
    const invitation = await transaction.serviceInvitation.upsert({ where: { engagementId: engagement.id }, create: {
      engagementId: engagement.id, email: proposal.merchantOwnerEmail, tokenHash: hash, issuedById: person.id, issuedByName: person.name,
      expiresAt: new Date(at.getTime() + 7 * 24 * 60 * 60 * 1000), createdAt: at, updatedAt: at,
    }, update: { tokenHash: hash, deliveryStatus: "pending", expiresAt: new Date(at.getTime() + 7 * 24 * 60 * 60 * 1000), issuedById: person.id, issuedByName: person.name, updatedAt: at }, select: { id: true } });
    return { enquiryId: id, engagementId: engagement.id, invitationId: invitation.id, email: proposal.merchantOwnerEmail, merchantName: proposal.merchantOwnerName, token, hash, actor: { id: person.id, name: person.name } };
  }
  async function deliver(issued: IssuedInvitation): Promise<DeliveryResult> {
    let failed = false;
    try {
      const link = new URL(`/service-invitations/${issued.token}`, config.baseURL).href;
      await config.sendEmail({ to: issued.email, subject: "Your PeppyPress service engagement", text: [
        `Hello ${issued.merchantName},`, "", "Your agreed PeppyPress service engagement is ready to link to your own workspace.",
        "Sign in or create a seller account with this email address, verify your email, then explicitly accept this invitation:", "", link, "",
        "This single-use link expires in seven days. Opening it does not accept the invitation.",
        "Accepting links the engagement to your own workspace. It does not give anyone staff or member access to your workspace.",
      ].join("\n") });
    } catch { failed = true; }
    const deliveryStatus = await database.$transaction(async (transaction) => {
      await lockEnquiry(transaction, issued.enquiryId);
      const changed = await transaction.serviceInvitation.updateMany({ where: { id: issued.invitationId, tokenHash: issued.hash }, data: { deliveryStatus: failed ? "failed" : "sent", updatedAt: now() } });
      if (changed.count) await event(transaction, issued.enquiryId, issued.actor, failed ? "invitation_delivery_failed" : "invitation_sent", { engagementId: issued.engagementId, invitationId: issued.invitationId }, now());
      // A newer resend may have replaced this token while the provider call
      // was in flight. Report the active invitation's state as well as keeping
      // its database marker safe from an older delivery result.
      return (await transaction.serviceInvitation.findUniqueOrThrow({ where: { id: issued.invitationId }, select: { deliveryStatus: true } })).deliveryStatus;
    });
    return { engagementId: issued.engagementId, deliveryFailed: deliveryStatus === "failed", deliveryStatus };
  }
  return {
    list(actor: IntakeActor, input?: unknown) {
      return withIntake(actor, async (transaction) => {
        const data = fields(input ?? {}, ["status", "assigneeId", "page"]);
        const status = data.status === "" ? undefined : data.status;
        if (status !== undefined && (typeof status !== "string" || !(INTAKE_STATUSES as readonly string[]).includes(status))) throw new ServiceDeskError(400, "Choose a valid enquiry status.");
        if (data.assigneeId !== undefined && (typeof data.assigneeId !== "string" || data.assigneeId.length > 200)) throw new ServiceDeskError(400, "Choose a valid enquiry assignee.");
        const pageValue = data.page === undefined || data.page === "" ? 1 : typeof data.page === "string" && /^\d+$/.test(data.page) ? Number(data.page) : data.page;
        if (typeof pageValue !== "number" || !Number.isSafeInteger(pageValue) || pageValue < 1 || pageValue > 1_000_000) throw new ServiceDeskError(400, "Choose a valid queue page.");
        const filters: Prisma.ShopEnquiryWhereInput[] = [];
        if (status === "new") filters.push({ OR: [{ workflow: { is: null } }, { workflow: { is: { status: "new" } } }] });
        else if (status) filters.push({ workflow: { is: { status } } });
        if (data.assigneeId === "unassigned") filters.push({ OR: [{ workflow: { is: null } }, { workflow: { is: { assigneeId: null } } }] });
        else if (data.assigneeId) filters.push({ workflow: { is: { assigneeId: data.assigneeId as string } } });
        const where = { AND: filters };
        const [total, rows] = await Promise.all([
          transaction.shopEnquiry.count({ where }),
          transaction.shopEnquiry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (pageValue - 1) * 25, take: 25,
            select: { id: true, name: true, email: true, createdAt: true, workflow: { select: { status: true, version: true, assignee: { select: personSelect } } } } }),
        ]);
        return { records: rows.map((row) => ({ id: row.id, name: row.name, email: row.email, createdAt: row.createdAt, status: row.workflow?.status as IntakeStatus ?? "new", version: row.workflow?.version ?? 1, assignee: row.workflow?.assignee ?? null })), total, page: pageValue, pageSize: 25 };
      });
    },
    get(actor: IntakeActor, id: string) { return withIntake(actor, async (transaction) => { enquiryId(id); return readDetail(transaction, id); }); },
    assignees(actor: IntakeActor) {
      return withIntake(actor, (transaction) => transaction.user.findMany({ where: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] }, intakeGrant: { is: { active: true } } }, select: personSelect, orderBy: [{ name: "asc" }, { id: "asc" }] }));
    },
    assign(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, ["assigneeId"], async (transaction, person, workflow, data, at) => {
        const assigneeId = data.assigneeId;
        if (assigneeId !== null && (typeof assigneeId !== "string" || !await transaction.user.findFirst({ where: { id: assigneeId, emailVerified: true, banned: false, role: { in: ["seller", "admin"] }, intakeGrant: { is: { active: true } } }, select: { id: true } }))) throw new ServiceDeskError(400, "Assign to a verified intake account or leave the enquiry unassigned.");
        await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { assigneeId: assigneeId as string | null } });
        await event(transaction, id, person, "assigned", { from: workflow.assigneeId, to: assigneeId as string | null }, at);
      });
    },
    startQualification(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, [], async (transaction, person, workflow, _data, at) => {
        if (workflow.status !== "new") throw new ServiceDeskError(409, "Only a new enquiry can enter qualification.");
        await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { status: "in_qualification" } });
        await event(transaction, id, person, "qualification_started", { from: "new", to: "in_qualification" }, at);
      });
    },
    addNote(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, ["body"], async (transaction, person, _workflow, data, at) => {
        const note = await transaction.enquiryNote.create({ data: { enquiryId: id, body: text(data.body, "Internal note", 4000), actorId: person.id, actorName: person.name, createdAt: at }, select: { id: true } });
        await event(transaction, id, person, "note_added", { noteId: note.id }, at);
      });
    },
    prepareProposal(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, ["summary", "merchantOwnerName", "merchantOwnerEmail"], async (transaction, person, workflow, data, at) => {
        if (workflow.status !== "in_qualification") throw new ServiceDeskError(409, "Prepare or edit a proposal while the enquiry is in qualification.");
        const proposal = { summary: text(data.summary, "Proposal summary", 4000), merchantOwnerName: text(data.merchantOwnerName, "Merchant owner name", 100), merchantOwnerEmail: email(data.merchantOwnerEmail) };
        const saved = await transaction.serviceProposal.upsert({ where: { enquiryId: id }, create: { enquiryId: id, ...proposal, createdAt: at, updatedAt: at }, update: { ...proposal, updatedAt: at } });
        if (saved.sentAt) throw new ServiceDeskError(409, "A sent proposal is frozen.");
        await event(transaction, id, person, "proposal_prepared", { proposalId: saved.id }, at);
      });
    },
    sendProposal(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, [], async (transaction, person, workflow, _data, at) => {
        if (workflow.status !== "in_qualification") throw new ServiceDeskError(409, "Only a prepared proposal in qualification can be recorded as sent.");
        const proposal = await transaction.serviceProposal.findUnique({ where: { enquiryId: id } });
        if (!proposal || proposal.sentAt) throw new ServiceDeskError(409, "Prepare the proposal before recording it as sent.");
        await transaction.serviceProposal.update({ where: { id: proposal.id }, data: { sentAt: at, updatedAt: at } });
        await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { status: "proposal_sent" } });
        await event(transaction, id, person, "proposal_sent", { proposalId: proposal.id, from: workflow.status, to: "proposal_sent" }, at);
      });
    },
    recordAcceptance(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, ["evidence"], async (transaction, person, workflow, data, at) => {
        if (workflow.status !== "proposal_sent") throw new ServiceDeskError(409, "Record acceptance for a sent proposal before converting the enquiry.");
        const proposal = await transaction.serviceProposal.findUnique({ where: { enquiryId: id } });
        if (!proposal?.sentAt) throw new ServiceDeskError(409, "The sent proposal is unavailable.");
        await transaction.proposalAcceptance.create({ data: { proposalId: proposal.id, evidence: text(data.evidence, "Acceptance evidence", 4000), actorId: person.id, actorName: person.name, createdAt: at } });
        await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { status: "accepted" } });
        await event(transaction, id, person, "proposal_accepted", { proposalId: proposal.id, from: "proposal_sent", to: "accepted" }, at);
      });
    },
    close(actor: IntakeActor, id: string, input: unknown) {
      return mutate(actor, id, input, ["reason"], async (transaction, person, workflow, data, at) => {
        if (!["new", "in_qualification", "proposal_sent"].includes(workflow.status)) throw new ServiceDeskError(409, "An accepted enquiry cannot be closed through intake.");
        const reason = text(data.reason, "Closure reason", 4000);
        await transaction.enquiryWorkflow.update({ where: { enquiryId: id }, data: { status: "closed", closedReason: reason } });
        await event(transaction, id, person, "closed", { from: workflow.status, to: "closed", reason }, at);
      });
    },
    async convert(actor: IntakeActor, id: string): Promise<DeliveryResult> {
      const prepared = await withIntake(actor, async (transaction, person): Promise<{ issued: IssuedInvitation } | { existing: DeliveryResult }> => {
        await lockEnquiry(transaction, id);
        const workflow = await transaction.enquiryWorkflow.findUnique({ where: { enquiryId: id }, include: { proposal: { include: { acceptance: true } } } });
        const proposal = workflow?.proposal;
        if (workflow?.status !== "accepted" || !proposal?.acceptance || !proposal.sentAt) throw new ServiceDeskError(409, "Record the merchant's acceptance of the sent proposal before converting this enquiry.");
        const existing = await transaction.serviceEngagement.findUnique({ where: { enquiryId: id }, include: { invitation: true } });
        if (existing?.invitation) return { existing: { engagementId: existing.id, deliveryFailed: existing.invitation.deliveryStatus === "failed", deliveryStatus: existing.invitation.deliveryStatus } };
        const at = now();
        const engagement = existing ?? await transaction.serviceEngagement.create({ data: { enquiryId: id, proposalId: proposal.id, createdById: person.id, createdByName: person.name, createdAt: at } });
        const issued = await issue(transaction, id, engagement, proposal, person, at);
        if (!existing) await event(transaction, id, person, "converted", { engagementId: engagement.id, proposalId: proposal.id }, at);
        return { issued };
      });
      return "existing" in prepared ? prepared.existing : deliver(prepared.issued);
    },
    async resendInvitation(actor: IntakeActor, id: string): Promise<DeliveryResult> {
      const prepared = await withIntake(actor, async (transaction, person) => {
        await lockEnquiry(transaction, id);
        const engagement = await transaction.serviceEngagement.findUnique({ where: { enquiryId: id }, include: { invitation: true, proposal: true } });
        if (!engagement?.invitation) throw new ServiceDeskError(404, "Convert this accepted enquiry before sending an invitation.");
        if (engagement.workspaceId || engagement.invitation.acceptedAt || engagement.invitation.cancelledAt) throw new ServiceDeskError(409, "This invitation can no longer be resent.");
        const at = now();
        const issued = await issue(transaction, id, engagement, engagement.proposal, person, at);
        await event(transaction, id, person, "invitation_replaced", { engagementId: engagement.id, invitationId: issued.invitationId }, at);
        return issued;
      });
      return deliver(prepared);
    },
    async previewInvitation(token: unknown) {
      const hash = hashInvitationToken(token);
      if (!hash) return null;
      const invitation = await database.serviceInvitation.findUnique({ where: { tokenHash: hash }, select: { email: true, expiresAt: true, acceptedAt: true, cancelledAt: true, engagement: { select: { proposal: { select: { merchantOwnerName: true, summary: true } } } } } });
      return invitation ? { email: invitation.email, merchantName: invitation.engagement.proposal.merchantOwnerName, proposalSummary: invitation.engagement.proposal.summary, status: invitationStatus(invitation), expiresAt: invitation.expiresAt } : null;
    },
    async merchantWorkspace(actor: IntakeActor) {
      const current = await verifiedIntakeAccount(database, actor);
      if (current.role !== "seller" || actor.role !== "seller") throw new ServiceDeskError(403, "A verified seller account is required to link your workspace.");
      return database.workspace.findUnique({ where: { ownerId: current.id }, select: { id: true, name: true } });
    },
    async acceptInvitation(actor: IntakeActor, token: unknown, input: unknown): Promise<{ engagementId: string; workspaceId: string }> {
      const data = fields(input, ["workspaceId"]);
      if (data.workspaceId !== null && (typeof data.workspaceId !== "string" || !data.workspaceId || data.workspaceId.length > 200)) throw new ServiceDeskError(400, "Choose your own workspace or explicitly create it when accepting.");
      const hash = hashInvitationToken(token);
      if (!hash) throw new ServiceDeskError(404, "Invitation not found.");
      const location = await database.serviceInvitation.findUnique({ where: { tokenHash: hash }, select: { engagement: { select: { enquiryId: true } } } });
      if (!location) throw new ServiceDeskError(404, "Invitation not found.");
      return database.$transaction(async (transaction) => {
        await lockEnquiry(transaction, location.engagement.enquiryId);
        // Do not lock the user row before the owner-key UPSERT. A concurrent
        // PP-002 insert can hold that unique key while checking its user FK;
        // a user FOR UPDATE here would create the opposite lock order.
        const current = await verifiedIntakeAccount(transaction, actor);
        if (current.role !== "seller" || actor.role !== "seller") throw new ServiceDeskError(403, "A verified seller account is required to link your workspace.");
        const invitation = await transaction.serviceInvitation.findUnique({ where: { tokenHash: hash }, include: { engagement: true } });
        if (!invitation || invitation.engagement.enquiryId !== location.engagement.enquiryId) throw new ServiceDeskError(404, "Invitation not found.");
        if (invitationStatus(invitation) !== "pending" || invitation.engagement.workspaceId) throw new ServiceDeskError(409, "This invitation has expired or is no longer available. Ask the intake team for a new link.");
        if (typeof actor.email !== "string" || actor.email.trim().toLowerCase() !== invitation.email || current.email.trim().toLowerCase() !== invitation.email) throw new ServiceDeskError(403, "Sign in with the verified seller email address this invitation was sent to.");
        const at = now();
        let workspaceId: string;
        if (data.workspaceId === null) {
          // Native UPSERT resolves races with PP-002 personal provisioning. No
          // existing owner, workspace name or timestamp is replaced.
          const rows = await transaction.$queryRaw<{ id: string }[]>`
            INSERT INTO workspaces (id, owner_id, name) VALUES (${randomUUID()}, ${current.id}, ${`${current.name.slice(0, 188)}'s workspace`})
            ON CONFLICT (owner_id) DO UPDATE SET owner_id=EXCLUDED.owner_id RETURNING id
          `;
          workspaceId = rows[0].id;
        } else {
          const owned = await transaction.workspace.findFirst({ where: { id: data.workspaceId as string, ownerId: current.id }, select: { id: true } });
          if (!owned) throw new ServiceDeskError(403, "Choose the workspace you own. Delegated workspace access is not ownership.");
          workspaceId = owned.id;
        }
        const consumed = await transaction.serviceInvitation.updateMany({ where: { id: invitation.id, tokenHash: hash, acceptedAt: null, cancelledAt: null, expiresAt: { gt: at } }, data: { acceptedAt: at, acceptedById: current.id, updatedAt: at } });
        if (consumed.count !== 1) throw new ServiceDeskError(409, "This invitation is no longer available.");
        await transaction.serviceEngagement.update({ where: { id: invitation.engagement.id }, data: { workspaceId, merchantUserId: current.id } });
        await event(transaction, location.engagement.enquiryId, current, "invitation_accepted", { engagementId: invitation.engagement.id, invitationId: invitation.id, workspaceId }, at);
        return { engagementId: invitation.engagement.id, workspaceId };
      });
    },
  };
}
