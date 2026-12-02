import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkRetryCompletion, ArtworkUploadForm } from "@/components/artwork/upload-form";
import { ArtworkRightsForm } from "@/components/artwork/rights-form";
import { QueuePreviewForm } from "@/components/render-jobs/queue-form";
import { StartPrint } from "@/components/prints/start-print";
import { getPrintService } from "@/lib/prints/runtime";
import { ArtworkTime, artworkCard, artworkLink, rightsLabels } from "@/components/artwork/presentation";
import { getArtworkService } from "@/lib/artwork/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Artwork versions and rights | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; artworkId: string }> };
type Detail = Awaited<ReturnType<ReturnType<typeof getArtworkService>["get"]>>;
type Rights = NonNullable<Detail["versions"][number]["rights"]>;
const uploadLabels: Record<string, string> = { pending: "Waiting for the file", processing: "Validating the stored file", failed: "Upload incomplete", interrupted: "Upload link expired" };
const failureLabels: Record<string, string> = { invalid_file: "The file could not be validated as the selected PNG or JPEG master. Upload the complete file again.", upload_incomplete: "The file did not reach storage. Select it again to retry the upload.", version_conflict: "The stored file changed during recovery. Start a new upload; the previous current version is retained.", storage_unavailable: "Private storage could not finish this request. Retry completion or upload the file again." };
function RightsRecord({ rights, workspaceId }: { rights: Rights; workspaceId: string }) {
  return <div className="mt-4"><p className="text-sm font-medium">Rights revision {rights.revision} · {rights.status === "reviewed" ? "Reviewed by workspace owner" : "Rights to confirm"}</p><p className="mt-2 text-xs text-muted-foreground">Recorded by {rights.actorName} · <ArtworkTime value={rights.createdAt} /></p>
    {rights.missing.length > 0 && <p className="mt-3 text-sm">Still to confirm: {rights.missing.map((key) => rightsLabels[key] ?? key).join(", ")}</p>}
    <dl className="mt-4 grid gap-4 sm:grid-cols-2">{Object.entries(rightsLabels).filter(([key]) => !["briefId"].includes(key)).map(([key, label]) => <div key={key} className="min-w-0"><dt className="text-xs font-semibold text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{key === "referenceUrl" && rights.referenceUrl ? <a href={rights.referenceUrl} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">{rights.referenceUrl}</a> : (rights as unknown as Record<string, unknown>)[key] as string || "To confirm"}</dd></div>)}</dl>
    {rights.brief && <p className="mt-4 text-sm"><Link href={`/workspaces/${workspaceId}/brand-range/${rights.brief.id}`} prefetch={false} className={artworkLink}>Related brief: {rights.brief.title}</Link></p>}
  </div>;
}
async function ArtworkDetail({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, artworkId } = await params;
  const data = await (async () => { try { return await getArtworkService().get(user, workspaceId, artworkId); } catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) notFound(); throw error; } })();
  const current = data.versions[0]; const incomplete = data.uploads.filter((upload) => upload.status !== "completed");
  const prints = await getPrintService().listForArtwork(user, workspaceId, artworkId);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <Link href={`/workspaces/${workspaceId}/artwork`} prefetch={false} className={artworkLink}>Back to Artwork</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Artwork</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.artwork.title}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">Stable artwork ID: {data.artwork.id}</p>
    {current && data.permissions.canUpload && <Link href={`/workspaces/${workspaceId}/products/new?artworkId=${encodeURIComponent(artworkId)}`} prefetch={false} className={artworkLink + " mt-4"}>Create product</Link>}
    <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">{current ? `Current master: version ${current.number}` : "No completed master yet"}</h2><p className="mt-3 text-sm text-muted-foreground">Each version keeps its original bytes and a permanent version ID. Upload completion does not mark rights reviewed. A failed replacement leaves the current master available.</p>{data.permissions.canUpload && <ArtworkUploadForm key={artworkId} workspaceId={workspaceId} artworkId={artworkId} />}</section>
    {data.versions.length > 0 && data.permissions.canUpload && <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Generate preview batch</h2><QueuePreviewForm key={artworkId + ":previews"} workspaceId={workspaceId} versions={data.versions.map((version) => ({ id: version.id, label: `Version ${version.number} · ${version.filename}` }))} /><Link href={`/workspaces/${workspaceId}/jobs`} prefetch={false} className={artworkLink + " mt-3"}>Open Jobs and alerts</Link></section>}
    {incomplete.length > 0 && <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Incomplete uploads</h2><p className="mt-3 text-sm text-muted-foreground">Retry completion if the file reached storage. If it was interrupted, invalid or expired, select the file again above to start another upload.</p><ul className="mt-3 divide-y">{incomplete.map((upload) => <li key={upload.id} className="py-4"><p className="text-sm font-medium [overflow-wrap:anywhere]">{upload.filename}</p><p className="mt-2 text-sm">{uploadLabels[upload.status] ?? "Upload incomplete"} · {(upload.byteSize / 1024 / 1024).toFixed(2)} MiB</p><p className="mt-2 text-xs text-muted-foreground">Started <ArtworkTime value={upload.createdAt} /> · upload link expires <ArtworkTime value={upload.expiresAt} /></p>{upload.failureReason && <p className="mt-2 text-sm text-destructive">{failureLabels[upload.failureReason] ?? "The upload could not be completed. Select the file again to retry."}</p>}{data.permissions.canUpload && upload.canComplete && <ArtworkRetryCompletion workspaceId={workspaceId} artworkId={artworkId} uploadId={upload.id} />}</li>)}</ul></section>}
    {prints.records.length > 0 && <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Saved print preparations</h2><ul className="mt-3 divide-y">{prints.records.map((print) => <li key={print.id} className="py-3"><Link href={`/workspaces/${workspaceId}/artwork/${artworkId}/prints/${print.id}`} prefetch={false} className={artworkLink}>{print.title}</Link><p className="text-sm">Current revision {print.currentRevision} · {print.latestApprovedRevision ? `Latest approved revision ${print.latestApprovedRevision}` : "Awaiting first approval"}</p></li>)}</ul></section>}
    <section className="mt-8" aria-labelledby="version-history-heading"><h2 id="version-history-heading" className="text-2xl font-semibold">Versions and rights</h2>{!data.versions.length && <p className="mt-3 text-muted-foreground">Finish a valid upload to record this master’s dimensions, checksum and rights.</p>}
      <ol className="mt-5 space-y-6">{data.versions.map((version) => {
        const file = `/api/workspaces/${workspaceId}/artworks/${artworkId}/versions/${version.id}/file`;
        return <li key={version.id} id={`version-${version.id}`} className={artworkCard}><h3 className="text-xl font-semibold">Version {version.number}{version.id === current?.id ? " · Current" : ""}</h3><p className="mt-2 text-sm [overflow-wrap:anywhere]">{version.filename}</p><p className="mt-2 text-xs text-muted-foreground">Uploaded by {version.uploader.name} · <ArtworkTime value={version.createdAt} /></p>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-xs font-semibold text-muted-foreground">Version ID</dt><dd className="mt-1 [overflow-wrap:anywhere]">{version.id}</dd></div><div><dt className="text-xs font-semibold text-muted-foreground">Verified file</dt><dd className="mt-1">{version.contentType} · {version.width} × {version.height} pixels · {(version.byteSize / 1024 / 1024).toFixed(2)} MiB{version.hasAlpha ? " · Alpha channel preserved" : ""}</dd></div><div className="sm:col-span-2"><dt className="text-xs font-semibold text-muted-foreground">SHA-256 of original bytes</dt><dd className="mt-1 break-all font-mono text-xs">{version.sha256}</dd></div></dl>
          <div className="mt-3 flex flex-wrap gap-6"><a href={file} target="_blank" rel="noreferrer" className={artworkLink}>Open private preview of version {version.number}</a><a href={file + "?download=1"} className={artworkLink}>Download version {version.number}</a><a href={`#version-${version.id}`} className={artworkLink}>Link to this version</a></div>
          {data.permissions.canUpload && <QueuePreviewForm workspaceId={workspaceId} versions={[{ id: version.id, label: `Version ${version.number}` }]} single />}
          {data.permissions.canUpload && <StartPrint workspaceId={workspaceId} artworkId={artworkId} versionId={version.id} />}
          <div className="mt-5 border-t pt-5"><h4 className="font-semibold">Rights for version {version.number}</h4>{version.rights ? <RightsRecord rights={version.rights} workspaceId={workspaceId} /> : <p className="mt-3 text-sm">Rights to confirm. No rights record has been saved for this version.</p>}
            {data.permissions.canEditRights && <details className="mt-5 rounded-lg border p-4"><summary className="min-h-8 cursor-pointer text-sm font-semibold">Edit rights for version {version.number}</summary><ArtworkRightsForm key={version.id + ":" + (version.rights?.revision ?? 0)} workspaceId={workspaceId} artworkId={artworkId} versionId={version.id} rights={version.rights} briefs={data.briefs} canReview={data.permissions.canReviewRights} /></details>}
          </div>
          {version.rightsHistory.length > 0 && <details className="mt-5 rounded-lg border p-4"><summary className="min-h-8 cursor-pointer text-sm font-semibold">Rights history for version {version.number}</summary><ol className="divide-y">{version.rightsHistory.map((rights) => <li key={rights.revision} className="py-4"><RightsRecord rights={rights} workspaceId={workspaceId} /></li>)}</ol></details>}
        </li>;
      })}</ol>
    </section>
  </main>;
}
export default function ArtworkDetailPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading artwork versions…</p>}><ArtworkDetail {...props} /></Suspense>; }
