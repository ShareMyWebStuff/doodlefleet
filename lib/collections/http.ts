import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { CollectionValidationError } from "@/lib/collections/policy";
import { ProductValidationError } from "@/lib/products/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export function collectionApiError(error: unknown) {
  if (error instanceof CollectionValidationError || error instanceof ProductValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return artworkApiError(error);
}
export function singleCollectionQuery(url: URL, field: string, fallback?: string) {
  if (url.searchParams.getAll(field).length > 1) throw new WorkspaceAccessError(400, `Provide ${field} only once.`);
  return url.searchParams.get(field) ?? fallback;
}
