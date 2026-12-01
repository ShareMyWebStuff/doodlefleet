import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthEmail } from "@/lib/auth/config";
import {
  getVerifiedWorkspaceActor, lockWorkspace, withWorkspaceAccess, WorkspaceAccessError,
  type WorkspaceActor, type WorkspaceMemberRole,
} from "@/lib/workspaces/access";

type InvitationConfiguration = {
  database: PrismaClient;
  baseURL: string;
  sendEmail: (message: AuthEmail) => Promise<void>;
};
type InvitationState = { acceptedAt: Date | null; cancelledAt: Date | null; expiresAt: Date };
export type InvitationStatus = "pending" | "expired" | "accepted" | "cancelled";
const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const personSelect = { id: true, name: true, email: true } as const;

function invitationStatus(invitation: InvitationState): InvitationStatus {
  if (invitation.acceptedAt) return "accepted";
  if (invitation.cancelledAt) return "cancelled";
  return invitation.expiresAt.getTime() <= Date.now() ? "expired" : "pending";
}

function recipientEmail(value: unknown): string {
  if (typeof value !== "string") throw new WorkspaceAccessError(400, "Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new WorkspaceAccessError(400, "Enter a valid email address.");
  }
  return email;
}

function memberRole(value: unknown): WorkspaceMemberRole {
  if (value !== "operator" && value !== "reviewer") throw new WorkspaceAccessError(400, "Choose Operator or Reviewer.");
  return value;
}

function tokenHash(value: unknown): string | null {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) return null;
  return createHash("sha256").update(value).digest("hex");
}

function freshToken() {
  const token = randomBytes(32).toString("hex");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

function requirePending(invitation: InvitationState) {
  const status = invitationStatus(invitation);
  if (status !== "pending") {
    throw new WorkspaceAccessError(409, `This invitation is ${status}. Ask the workspace owner for a new invitation.`);
  }
}

// Raw tokens exist only long enough to construct the email. They are never
// stored, logged, returned to the owner, or included in audit records.
export function createInvitationService(config: InvitationConfiguration) {
  const { database, sendEmail } = config;

  async function deliver(issued: {
    id: string; workspaceId: string; workspaceName: string; email: string; role: string; token: string; hash: string;
  }): Promise<{ invitationId: string; deliveryFailed: boolean }> {
    let deliveryFailed = false;
    try {
      const url = new URL(`/invitations/${issued.token}`, config.baseURL).href;
      await sendEmail({
        to: issued.email,
        subject: `You're invited to ${issued.workspaceName} on PeppyPress`,
        text: [
          `You've been invited to ${issued.workspaceName} as ${issued.role === "operator" ? "an Operator" : "a Reviewer"}.`,
          "",
          issued.role === "operator" ? "You can view, create and edit draft listings." : "You can view draft listings.",
          "Sign in or create an account with this email address, verify your email, and explicitly accept the invitation:",
          "", url, "",
          "This single-use invitation expires in seven days. Opening the link does not grant access.",
          "If you were not expecting this invitation, you can ignore it.",
        ].join("\n"),
      });
    } catch {
      // Provider errors can contain the recipient and token; never log them.
      deliveryFailed = true;
    }
    await database.$transaction(async (transaction) => {
      await lockWorkspace(transaction, issued.workspaceId);
      // A concurrent resend may already have replaced this link. Its delivery
      // result must not be overwritten by the result for an older token.
      await transaction.workspaceInvitation.updateMany({
        where: { id: issued.id, workspaceId: issued.workspaceId, tokenHash: issued.hash },
        data: { deliveryStatus: deliveryFailed ? "failed" : "sent" },
      });
    });
    return { invitationId: issued.id, deliveryFailed };
  }

  return {
    async invite(actor: WorkspaceActor, workspaceId: string, emailInput: unknown, roleInput: unknown) {
      const email = recipientEmail(emailInput);
      const role = memberRole(roleInput);
      const issued = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction, access) => {
        const owner = await transaction.user.findUniqueOrThrow({ where: { id: access.ownerId }, select: { email: true } });
        if (owner.email.toLowerCase() === email) throw new WorkspaceAccessError(400, "The workspace owner already has access.");
        const member = await transaction.workspaceMembership.findFirst({
          where: { workspaceId, user: { email: { equals: email, mode: "insensitive" } } }, select: { userId: true },
        });
        if (member) throw new WorkspaceAccessError(409, "This person already has access to the workspace.");
        const pending = await transaction.workspaceInvitation.findFirst({
          where: { workspaceId, email, acceptedAt: null, cancelledAt: null }, select: { id: true },
        });
        if (pending) throw new WorkspaceAccessError(409, "An invitation already exists. Resend or cancel it first.");
        const { token, hash } = freshToken();
        const invitation = await transaction.workspaceInvitation.create({ data: {
          workspaceId, email, role, tokenHash: hash, invitedById: actor.id,
          expiresAt: new Date(Date.now() + invitationLifetime),
        }, select: { id: true } });
        await transaction.workspaceAccessAudit.create({ data: {
          workspaceId, actorId: actor.id, event: "invited", targetEmail: email, invitationId: invitation.id,
        } });
        return { id: invitation.id, workspaceId, workspaceName: access.name, email, role, token, hash };
      });
      return deliver(issued);
    },

    async resend(actor: WorkspaceActor, workspaceId: string, invitationId: string) {
      const issued = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction, access) => {
        const invitation = await transaction.workspaceInvitation.findFirst({ where: { id: invitationId, workspaceId } });
        if (!invitation) throw new WorkspaceAccessError(404, "Invitation not found.");
        if (invitation.acceptedAt || invitation.cancelledAt) throw new WorkspaceAccessError(409, "This invitation can no longer be resent.");
        const { token, hash } = freshToken();
        await transaction.workspaceInvitation.update({ where: { id: invitation.id }, data: {
          tokenHash: hash, expiresAt: new Date(Date.now() + invitationLifetime), deliveryStatus: "pending",
        } });
        await transaction.workspaceAccessAudit.create({ data: {
          workspaceId, actorId: actor.id, event: "resent", targetEmail: invitation.email, invitationId: invitation.id,
        } });
        return { id: invitation.id, workspaceId, workspaceName: access.name, email: invitation.email, role: invitation.role, token, hash };
      });
      return deliver(issued);
    },

    async cancel(actor: WorkspaceActor, workspaceId: string, invitationId: string): Promise<void> {
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction) => {
        const invitation = await transaction.workspaceInvitation.findFirst({ where: { id: invitationId, workspaceId } });
        if (!invitation) throw new WorkspaceAccessError(404, "Invitation not found.");
        if (invitation.acceptedAt || invitation.cancelledAt) throw new WorkspaceAccessError(409, "This invitation can no longer be cancelled.");
        await transaction.workspaceInvitation.update({ where: { id: invitation.id }, data: { cancelledAt: new Date() } });
        await transaction.workspaceAccessAudit.create({ data: {
          workspaceId, actorId: actor.id, event: "cancelled", targetEmail: invitation.email, invitationId: invitation.id,
        } });
      });
    },

    async revoke(actor: WorkspaceActor, workspaceId: string, userId: string): Promise<void> {
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction, access) => {
        if (userId === access.ownerId) throw new WorkspaceAccessError(403, "The workspace owner's access cannot be revoked.");
        const member = await transaction.workspaceMembership.findUnique({
          where: { workspaceId_userId: { workspaceId, userId } }, select: { user: { select: { email: true } } },
        });
        if (!member) throw new WorkspaceAccessError(404, "Member not found.");
        await transaction.workspaceMembership.delete({ where: { workspaceId_userId: { workspaceId, userId } } });
        await transaction.workspaceAccessAudit.create({ data: {
          workspaceId, actorId: actor.id, event: "revoked", targetUserId: userId, targetEmail: member.user.email,
        } });
      });
    },

    people(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction, access) => {
        const [owner, members, invitations] = await Promise.all([
          transaction.user.findUniqueOrThrow({ where: { id: access.ownerId }, select: personSelect }),
          transaction.workspaceMembership.findMany({
            where: { workspaceId }, select: { userId: true, role: true, user: { select: personSelect } },
            orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
          }),
          transaction.workspaceInvitation.findMany({
            where: { workspaceId }, select: {
              id: true, email: true, role: true, expiresAt: true, deliveryStatus: true, acceptedAt: true, cancelledAt: true,
            }, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          }),
        ]);
        return {
          workspace: access, owner,
          members: members.map((member) => ({ ...member, role: member.role as WorkspaceMemberRole })),
          invitations: invitations.map((invitation) => ({
            id: invitation.id, email: invitation.email, role: invitation.role as WorkspaceMemberRole,
            expiresAt: invitation.expiresAt, deliveryStatus: invitation.deliveryStatus, status: invitationStatus(invitation),
          })),
        };
      });
    },

    async preview(token: unknown) {
      const hash = tokenHash(token);
      if (!hash) return null;
      const invitation = await database.workspaceInvitation.findUnique({
        where: { tokenHash: hash }, select: {
          email: true, role: true, expiresAt: true, acceptedAt: true, cancelledAt: true,
          workspace: { select: { id: true, name: true } },
        },
      });
      if (!invitation) return null;
      return {
        workspaceId: invitation.workspace.id, workspaceName: invitation.workspace.name,
        email: invitation.email, role: invitation.role as WorkspaceMemberRole,
        status: invitationStatus(invitation), expiresAt: invitation.expiresAt,
      };
    },

    async accept(actor: WorkspaceActor, token: unknown): Promise<{ workspaceId: string }> {
      const hash = tokenHash(token);
      if (!hash) throw new WorkspaceAccessError(404, "Invitation not found.");
      // The first read locates the lock only. The invitation and account are
      // read again under that lock before anything is changed.
      const location = await database.workspaceInvitation.findUnique({ where: { tokenHash: hash }, select: { workspaceId: true } });
      if (!location) throw new WorkspaceAccessError(404, "Invitation not found.");
      return database.$transaction(async (transaction) => {
        await lockWorkspace(transaction, location.workspaceId);
        const current = await getVerifiedWorkspaceActor(transaction, actor);
        const invitation = await transaction.workspaceInvitation.findUnique({ where: { tokenHash: hash } });
        if (!invitation || invitation.workspaceId !== location.workspaceId) throw new WorkspaceAccessError(404, "Invitation not found.");
        requirePending(invitation);
        if (typeof actor.email !== "string" || actor.email.trim().toLowerCase() !== invitation.email || current.email.trim().toLowerCase() !== invitation.email) {
          throw new WorkspaceAccessError(403, "Sign in with the verified email address this invitation was sent to.");
        }
        const workspace = await transaction.workspace.findUniqueOrThrow({ where: { id: invitation.workspaceId }, select: { ownerId: true } });
        if (workspace.ownerId === current.id) throw new WorkspaceAccessError(409, "The workspace owner already has access.");
        const existing = await transaction.workspaceMembership.findUnique({
          where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId: current.id } }, select: { userId: true },
        });
        if (existing) throw new WorkspaceAccessError(409, "You already have access to this workspace.");
        const acceptedAt = new Date();
        const consumed = await transaction.workspaceInvitation.updateMany({
          where: { id: invitation.id, tokenHash: hash, acceptedAt: null, cancelledAt: null, expiresAt: { gt: acceptedAt } },
          data: { acceptedAt, acceptedById: current.id },
        });
        if (consumed.count !== 1) throw new WorkspaceAccessError(409, "This invitation is no longer available.");
        await transaction.workspaceMembership.create({ data: {
          workspaceId: invitation.workspaceId, userId: current.id, role: memberRole(invitation.role),
        } });
        await transaction.workspaceAccessAudit.create({ data: {
          workspaceId: invitation.workspaceId, actorId: current.id, event: "accepted",
          targetEmail: invitation.email, targetUserId: current.id, invitationId: invitation.id,
        } });
        return { workspaceId: invitation.workspaceId };
      });
    },
  };
}
