import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { ListingEditorValidationError } from "@/lib/listings/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export function listingEditorApiError(error: unknown) {
  if (error instanceof ListingEditorValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  if (error instanceof Error && error.message.includes("This listing editor retains another product through an imported Etsy identity")) return artworkJson({ error: "This listing retains its imported Etsy product. Keep that product or start a separate listing.", field: "productId" }, 409);
  return artworkApiError(error);
}
export function listingLibraryQuery(url: URL, key: string) {
  if (url.searchParams.getAll(key).length > 1) throw new WorkspaceAccessError(400, `Provide ${key} only once.`);
  return url.searchParams.get(key) ?? undefined;
}
