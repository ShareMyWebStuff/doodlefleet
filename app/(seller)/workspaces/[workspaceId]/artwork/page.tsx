import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkUploadForm } from "@/components/artwork/upload-form";
import { QueuePreviewForm } from "@/components/render-jobs/queue-form";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getArtworkService } from "@/lib/artwork/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Artwork | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function ArtworkLibrary({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if (Array.isArray(query.q) || Array.isArray(query.page)) notFound();
  const search = query.q ?? ""; const requestedPage = query.page ?? "1";
  const { data, workspaces } = await (async () => {
    try { return { data: await getArtworkService().list(user, workspaceId, { q: search, page: requestedPage }), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const path = `/workspaces/${workspaceId}/artwork`;
  const pageHref = (page: number) => path + "?" + new URLSearchParams({ ...(search ? { q: search } : {}), page: String(page) });
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Studio</p><h1 className="mt-2 text-3xl font-semibold">Artwork</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Keep private master files, their original versions and the rights recorded for each version together.</p>
    <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="artwork" />
    <form action={path} method="get" className="mb-5 flex flex-wrap items-end gap-3"><label className="block min-w-0 flex-1 text-sm font-medium">Find artwork by title<input type="search" name="q" maxLength={200} defaultValue={query.q ?? ""} className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-base" /></label><button type="submit" className="min-h-11 rounded-lg border px-4 py-2 text-sm font-medium">Search artwork</button>{query.q && <Link href={path} prefetch={false} className={artworkLink}>Clear search</Link>}</form>
    <section className={artworkCard}><h2 className="text-xl font-semibold">{data.total} {data.total === 1 ? "artwork" : "artworks"}{query.q ? " matching your search" : " in this workspace"}</h2>
      {data.items.length ? <ul className="mt-3 divide-y">{data.items.map((artwork) => <li key={artwork.id} className="grid gap-3 py-4 sm:grid-cols-3"><div className="min-w-0"><Link href={`${path}/${artwork.id}`} prefetch={false} className={artworkLink}>{artwork.title}</Link><p className="text-xs text-muted-foreground">Updated <ArtworkTime value={artwork.updatedAt} /></p></div><div className="text-sm">{artwork.currentVersion ? <><p>Version {artwork.currentVersion.number} · {artwork.currentVersion.width} × {artwork.currentVersion.height}</p><p className="mt-2 text-muted-foreground">Rights {artwork.currentVersion.rights?.status === "reviewed" ? "reviewed" : "to confirm"}</p></> : <p>No completed master yet</p>}</div><div className="text-sm">{artwork.incompleteUploads > 0 && <p>{artwork.incompleteUploads} incomplete {artwork.incompleteUploads === 1 ? "upload" : "uploads"}</p>}<Link href={`${path}/${artwork.id}`} prefetch={false} className={artworkLink}>Open artwork and versions</Link></div></li>)}</ul> : <p className="mt-4 text-muted-foreground">{query.q ? "No artwork matches this search. Clear the search to see your library." : "No artwork yet. Upload a master to start the private library."}</p>}
      <nav aria-label="Artwork pages" className="mt-4 flex flex-wrap gap-5">{data.page > 1 && <Link href={pageHref(data.page - 1)} prefetch={false} className={artworkLink}>Previous page</Link>}{data.page < data.pages && <Link href={pageHref(data.page + 1)} prefetch={false} className={artworkLink}>Next page</Link>}</nav>
    </section>
    {data.items.some((artwork) => artwork.currentVersion) && <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Generate a preview batch</h2><p className="mt-3 text-sm text-muted-foreground">Select current versions from this page, or open an artwork to select an earlier version.</p><QueuePreviewForm key={workspaceId + ":batch"} workspaceId={workspaceId} versions={data.items.flatMap((artwork) => artwork.currentVersion ? [{ id: artwork.currentVersion.id, label: `${artwork.title} · Version ${artwork.currentVersion.number}` }] : [])} /></section>}
    <section id="upload-master" className={artworkCard + " mt-6 max-w-3xl"}><h2 className="text-xl font-semibold">Upload a master</h2><ArtworkUploadForm key={workspaceId} workspaceId={workspaceId} /></section>
  </main>;
}
export default function ArtworkPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading private artwork…</p>}><ArtworkLibrary {...props} /></Suspense>; }
