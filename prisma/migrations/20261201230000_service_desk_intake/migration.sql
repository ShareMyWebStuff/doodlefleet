-- PP-007 is additive. Anonymous answers, grants, roles, workspaces, tasks and
-- approvals are not backfilled or changed. Intake permission must be explicit.
BEGIN;

-- CreateTable
CREATE TABLE "intake_grants" (
    "user_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'operator-cli',
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "intake_grants_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "intake_grant_audits" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "event" VARCHAR(16) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'operator-cli',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_grant_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiry_workflows" (
    "enquiry_id" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'new',
    "version" INTEGER NOT NULL DEFAULT 1,
    "assignee_id" TEXT,
    "closed_reason" VARCHAR(4000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enquiry_workflows_pkey" PRIMARY KEY ("enquiry_id")
);

-- CreateTable
CREATE TABLE "enquiry_notes" (
    "id" TEXT NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sequence" SERIAL NOT NULL,

    CONSTRAINT "enquiry_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiry_events" (
    "id" TEXT NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "event" VARCHAR(32) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sequence" SERIAL NOT NULL,

    CONSTRAINT "enquiry_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_proposals" (
    "id" TEXT NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "summary" VARCHAR(4000) NOT NULL,
    "merchant_owner_name" VARCHAR(100) NOT NULL,
    "merchant_owner_email" VARCHAR(254) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_acceptances" (
    "proposal_id" TEXT NOT NULL,
    "evidence" VARCHAR(4000) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proposal_acceptances_pkey" PRIMARY KEY ("proposal_id")
);

-- CreateTable
CREATE TABLE "service_engagements" (
    "id" TEXT NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "proposal_id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "merchant_user_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_engagements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_invitations" (
    "id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "issued_by_id" TEXT NOT NULL,
    "issued_by_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "delivery_status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by_id" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "intake_grant_audits_user_created_idx" ON "intake_grant_audits"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "enquiry_workflows_status_assignee_idx" ON "enquiry_workflows"("status", "assignee_id");

-- CreateIndex
CREATE INDEX "enquiry_notes_enquiry_sequence_idx" ON "enquiry_notes"("enquiry_id", "sequence");

-- CreateIndex
CREATE INDEX "enquiry_events_enquiry_sequence_idx" ON "enquiry_events"("enquiry_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "service_proposals_enquiry_id_key" ON "service_proposals"("enquiry_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_engagements_enquiry_id_key" ON "service_engagements"("enquiry_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_engagements_proposal_id_key" ON "service_engagements"("proposal_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_invitations_engagement_id_key" ON "service_invitations"("engagement_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_invitations_token_hash_key" ON "service_invitations"("token_hash");

-- AddForeignKey
ALTER TABLE "intake_grants" ADD CONSTRAINT "intake_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enquiry_workflows" ADD CONSTRAINT "enquiry_workflows_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "shop_enquiries"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enquiry_workflows" ADD CONSTRAINT "enquiry_workflows_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enquiry_notes" ADD CONSTRAINT "enquiry_notes_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "shop_enquiries"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enquiry_events" ADD CONSTRAINT "enquiry_events_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "shop_enquiries"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_proposals" ADD CONSTRAINT "service_proposals_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiry_workflows"("enquiry_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposal_acceptances" ADD CONSTRAINT "proposal_acceptances_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "service_proposals"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_engagements" ADD CONSTRAINT "service_engagements_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "shop_enquiries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_engagements" ADD CONSTRAINT "service_engagements_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "service_proposals"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_engagements" ADD CONSTRAINT "service_engagements_workspace_id_merchant_user_id_fkey" FOREIGN KEY ("workspace_id", "merchant_user_id") REFERENCES "workspaces"("id", "owner_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_invitations" ADD CONSTRAINT "service_invitations_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "service_engagements"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "intake_grant_audits" ADD CONSTRAINT "intake_grant_audits_event_check" CHECK ("event" IN ('granted','revoked'));
ALTER TABLE "enquiry_workflows" ADD CONSTRAINT "enquiry_workflows_status_check" CHECK ("status" IN ('new','in_qualification','proposal_sent','accepted','closed'));
ALTER TABLE "enquiry_workflows" ADD CONSTRAINT "enquiry_workflows_version_check" CHECK ("version" >= 1);
ALTER TABLE "enquiry_workflows" ADD CONSTRAINT "enquiry_workflows_closed_reason_check" CHECK (("status" = 'closed' AND "closed_reason" IS NOT NULL AND length(btrim("closed_reason")) > 0) OR ("status" <> 'closed' AND "closed_reason" IS NULL));
ALTER TABLE "service_proposals" ADD CONSTRAINT "service_proposals_email_check" CHECK ("merchant_owner_email" = lower(btrim("merchant_owner_email")));
ALTER TABLE "service_engagements" ADD CONSTRAINT "service_engagements_workspace_pair_check" CHECK (("workspace_id" IS NULL) = ("merchant_user_id" IS NULL));
ALTER TABLE "service_invitations" ADD CONSTRAINT "service_invitations_email_check" CHECK ("email" = lower(btrim("email")));
ALTER TABLE "service_invitations" ADD CONSTRAINT "service_invitations_delivery_check" CHECK ("delivery_status" IN ('pending','sent','failed'));
ALTER TABLE "service_invitations" ADD CONSTRAINT "service_invitations_consumption_check" CHECK (("accepted_at" IS NULL) = ("accepted_by_id" IS NULL) AND NOT ("accepted_at" IS NOT NULL AND "cancelled_at" IS NOT NULL));

COMMIT;
