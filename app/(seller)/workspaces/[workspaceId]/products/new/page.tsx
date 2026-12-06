import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CreateProductForm } from "@/components/products/forms";
import { getProductService } from "@/lib/products/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Create product | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ artworkId?: string | string[] }> };
async function NewProduct({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const { artworkId } = await searchParams;
  if (Array.isArray(artworkId)) notFound();
  const data = await (async () => { try { return await getProductService().options(user, workspaceId, { artworkId }); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  if (artworkId && !data.artworks.some((artwork) => artwork.id === artworkId)) notFound();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link prefetch={false} href={`/workspaces/${workspaceId}/products`} className={artworkLink}>Back to Products</Link><h1 className="mt-4 text-3xl font-semibold">Create product</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Start from your artwork</h2>{data.artworks.length ? <CreateProductForm key={`${workspaceId}:${artworkId ?? ""}`} workspaceId={workspaceId} artworks={data.artworks} initialArtworkId={artworkId} /> : <div className="mt-4"><p>Upload a master in Artwork before creating a product.</p><Link prefetch={false} href={`/workspaces/${workspaceId}/artwork`} className={artworkLink + " mt-3"}>Open Artwork</Link></div>}</section></main>;
}
export default function NewProductPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening product form…</p>}><NewProduct {...props} /></Suspense>; }
