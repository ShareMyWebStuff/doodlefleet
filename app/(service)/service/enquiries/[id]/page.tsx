import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EnquiryActionForm, EnquiryAssigneeField, EnquiryTextField } from "@/components/service-desk/enquiry-action-form";
import { ENQUIRY_STATUS_LABELS } from "@/components/service-desk/status";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { requireIntakePage } from "@/lib/service-desk/pages";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export const metadata = { title: "Enquiry | DoodleFleet", robots: { index: false, follow: false } };
const card = "min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6";
const text = "whitespace-pre-wrap [overflow-wrap:anywhere]";
function timestamp(date: Date) { return <time dateTime={date.toISOString()}>{date.toISOString().replace("T", " ").slice(0, 16)} UTC</time>; }

async function Enquiry({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireIntakePage();
  const { id } = await params;
  const service = getServiceDeskService();
  const data = await (async () => {
    try { return { enquiry: await service.get(user, id), assignees: await service.assignees(user) }; }
    catch (error) {
      if (error instanceof ServiceDeskError && [403, 404].includes(error.status)) notFound();
      throw error;
    }
  })();
  const { enquiry, assignees } = data;
  const form = { enquiryId: enquiry.id, version: enquiry.version };
  const active = enquiry.status !== "closed";
  const canClose = ["new", "in_qualification", "proposal_sent"].includes(enquiry.status);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <Link href="/service/enquiries" prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Back to enquiries</Link>
    <p className="mt-3 text-sm font-medium text-primary">Service desk</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{enquiry.name}</h1>
    <p className="mt-3 font-medium">{ENQUIRY_STATUS_LABELS[enquiry.status] ?? enquiry.status}</p><p className="mt-2 text-sm text-muted-foreground">Received {timestamp(enquiry.createdAt)}</p>
    <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
      <section className={card} aria-labelledby="original-heading"><h2 id="original-heading" className="text-xl font-semibold">Original submission</h2>
        <p className="mt-2 text-sm text-muted-foreground">The merchant’s answers are kept as submitted, separately from internal qualification.</p>
        <dl className="mt-5 space-y-4"><div><dt className="text-sm text-muted-foreground">Contact</dt><dd className="mt-1 [overflow-wrap:anywhere]">{enquiry.name} · {enquiry.email}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Shop stage</dt><dd className="mt-1">{enquiry.stage === "starting" ? "Starting a shop" : enquiry.stage === "existing" ? "Existing shop" : enquiry.stage}</dd></div>
          {enquiry.shopUrl && <div><dt className="text-sm text-muted-foreground">Shop URL</dt><dd className={"mt-1 " + text}>{enquiry.shopUrl}</dd></div>}
          {enquiry.supportArea && <div><dt className="text-sm text-muted-foreground">Support requested</dt><dd className="mt-1 capitalize">{enquiry.supportArea}</dd></div>}
          <div><dt className="text-sm text-muted-foreground">Message</dt><dd className={"mt-2 " + text}>{enquiry.message}</dd></div>
        </dl>
      </section>
      <section className={card} aria-labelledby="qualification-heading"><h2 id="qualification-heading" className="text-xl font-semibold">Assignment and qualification</h2>
        <p className="mt-3">Assigned to <strong>{enquiry.assignee?.name ?? "Unassigned"}</strong></p>
        {active && <EnquiryActionForm {...form} command="assign" label="Save assignment"><EnquiryAssigneeField key={enquiry.assignee?.id ?? "unassigned"} current={enquiry.assignee} assignees={assignees} /></EnquiryActionForm>}
        {enquiry.status === "new" && <EnquiryActionForm {...form} command="start" label="Start qualification" />}
      </section>
      <section className={card} aria-labelledby="notes-heading"><h2 id="notes-heading" className="text-xl font-semibold">Internal qualification notes</h2>
        {enquiry.notes.length ? <ul className="mt-4 divide-y">{enquiry.notes.map((note) => <li key={note.id} className="py-4"><p className={text}>{note.body}</p><p className="mt-2 text-xs text-muted-foreground">{note.actorName} · {timestamp(note.createdAt)}</p></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No internal notes yet.</p>}
        {active && <EnquiryActionForm key={enquiry.notes.length} {...form} command="note" label="Add qualification note"><EnquiryTextField name="body" label="Internal note" rows={4} /></EnquiryActionForm>}
      </section>
      <section className={card} aria-labelledby="proposal-heading"><h2 id="proposal-heading" className="text-xl font-semibold">Proposal</h2>
        {enquiry.proposal ? <div className="mt-4 space-y-3"><p className={text}>{enquiry.proposal.summary}</p><p className="text-sm [overflow-wrap:anywhere]">Named merchant owner: <strong>{enquiry.proposal.merchantOwnerName}</strong> · {enquiry.proposal.merchantOwnerEmail}</p><p className="text-sm text-muted-foreground">{enquiry.proposal.sentAt ? <>Recorded as sent {timestamp(enquiry.proposal.sentAt)}. This wording is fixed.</> : "Prepared; not yet recorded as sent."}</p></div> : <p className="mt-3 text-sm text-muted-foreground">No proposal prepared.</p>}
        {enquiry.status === "in_qualification" && <>
          <EnquiryActionForm {...form} command="proposal" label={enquiry.proposal ? "Save prepared proposal" : "Prepare proposal"}>
            <EnquiryTextField name="summary" label="Proposal wording" defaultValue={enquiry.proposal?.summary ?? ""} rows={6} />
            <EnquiryTextField name="merchantOwnerName" label="Merchant owner’s name" defaultValue={enquiry.proposal?.merchantOwnerName ?? enquiry.name} maxLength={100} />
            <EnquiryTextField name="merchantOwnerEmail" label="Merchant owner’s email" defaultValue={enquiry.proposal?.merchantOwnerEmail ?? enquiry.email} maxLength={254} type="email" />
          </EnquiryActionForm>
          {enquiry.proposal && <div className="mt-5 border-t pt-4"><p className="text-sm text-muted-foreground">Send this proposal to the merchant through your agreed channel, then record it here. This action does not email the proposal.</p><EnquiryActionForm {...form} command="send-proposal" label="Record proposal as sent" /></div>}
        </>}
      </section>
      {(enquiry.status === "proposal_sent" || enquiry.acceptance) && <section className={card} aria-labelledby="acceptance-heading"><h2 id="acceptance-heading" className="text-xl font-semibold">Merchant’s explicit acceptance</h2>
        {enquiry.acceptance ? <div className="mt-4"><p className={text}>{enquiry.acceptance.evidence}</p><p className="mt-3 text-sm text-muted-foreground">Recorded by {enquiry.acceptance.actorName} · {timestamp(enquiry.acceptance.createdAt)}</p><p className="mt-3 text-sm text-muted-foreground">Proposal acceptance and invitation redemption are separate events.</p></div>
          : <><p className="mt-3 text-sm text-muted-foreground">Record the merchant’s words or a reference to their written acceptance of the proposal above.</p><EnquiryActionForm {...form} command="acceptance" label="Record merchant acceptance"><EnquiryTextField name="evidence" label="Evidence of explicit acceptance" rows={5} /></EnquiryActionForm></>}
      </section>}
      {enquiry.status === "accepted" && <section className={card} aria-labelledby="engagement-heading"><h2 id="engagement-heading" className="text-xl font-semibold">Managed-service engagement</h2>
        {enquiry.engagement ? <div className="mt-4 space-y-3">
          <p className="text-sm [overflow-wrap:anywhere]">Engagement {enquiry.engagement.id}</p><p className="text-sm text-muted-foreground">Created {timestamp(enquiry.engagement.createdAt)}</p>
          <p>{enquiry.engagement.workspaceId ? "Merchant workspace linked." : "Awaiting the merchant’s invitation redemption."}</p>
          {enquiry.engagement.invitation && <><p className="text-sm">Invitation: <strong className="capitalize">{enquiry.engagement.invitation.status}</strong> · Email delivery: <strong className="capitalize">{enquiry.engagement.invitation.deliveryStatus}</strong></p>
            <p className="text-sm text-muted-foreground">Expires {timestamp(enquiry.engagement.invitation.expiresAt)}</p>
            {enquiry.engagement.invitation.acceptedAt && <p className="text-sm text-muted-foreground">Redeemed {timestamp(enquiry.engagement.invitation.acceptedAt)}</p>}
          </>}
          {!enquiry.engagement.invitation?.acceptedAt && <><p className="text-sm text-muted-foreground">{enquiry.engagement.invitation?.deliveryStatus === "failed" ? "Delivery failed. Resend to try again; the existing engagement will be kept." : "Resending replaces the previous link."}</p><EnquiryActionForm {...form} command="resend" label="Resend invitation" /></>}
          <p className="text-sm text-muted-foreground">Intake access does not grant access to the merchant’s private workspace. The detailed service plan follows in a later step.</p>
        </div> : <><p className="mt-3 text-sm text-muted-foreground">Create one engagement for this accepted proposal and email an invitation to the named merchant owner. They must sign in, verify their email and explicitly link their own workspace.</p><EnquiryActionForm {...form} command="convert" label="Create engagement and invite merchant" /></>}
      </section>}
      {canClose && <section className={card} aria-labelledby="close-heading"><h2 id="close-heading" className="text-xl font-semibold">Close an unsuitable enquiry</h2><EnquiryActionForm {...form} command="close" label="Close enquiry" destructive><EnquiryTextField name="reason" label="Reason for closing" rows={3} /></EnquiryActionForm></section>}
      {enquiry.closedReason && <section className={card}><h2 className="text-xl font-semibold">Reason for closing</h2><p className={"mt-3 " + text}>{enquiry.closedReason}</p></section>}
      <section className={card} aria-labelledby="history-heading"><h2 id="history-heading" className="text-xl font-semibold">Enquiry history</h2>
        <ol className="mt-4 divide-y"><li className="py-3"><p>Submission received</p><p className="mt-1 text-xs text-muted-foreground">{timestamp(enquiry.createdAt)}</p></li>{enquiry.events.map((event) => <li key={event.id} className="py-3"><p className="capitalize">{event.event.replaceAll("_", " ")}</p><p className="mt-1 text-xs text-muted-foreground">{event.actorName} · {timestamp(event.createdAt)}</p></li>)}</ol>
      </section>
    </div>
  </main>;
}

export default function EnquiryPage(props: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading enquiry…</p>}><Enquiry {...props} /></Suspense>;
}
