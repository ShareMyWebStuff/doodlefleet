import "server-only";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { SupplierValidationError } from "@/lib/suppliers/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export function supplierApiError(error: unknown) {
  if (error instanceof SupplierValidationError) return artworkJson({ error: error.message, field: error.field }, error.status);
  return artworkApiError(error);
}

export async function supplierPhotoForm(request: Request, maximumBytes: number) {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data;")) throw new WorkspaceAccessError(415, "Choose a PNG or JPEG inspection photo.");
  const reader = request.body?.getReader(); if (!reader) throw new WorkspaceAccessError(400, "Choose a photo to upload.");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > maximumBytes + 65_536) { await reader.cancel(); throw new WorkspaceAccessError(413, "Choose an inspection photo no larger than 10 MiB."); } chunks.push(part.value); }
  } finally { reader.releaseLock(); }
  let form: FormData;
  try { form = await new Request(request.url, { method: "POST", headers: { "Content-Type": type }, body: new Uint8Array(Buffer.concat(chunks)) }).formData(); }
  catch { throw new WorkspaceAccessError(400, "The photo upload is incomplete. Select the file and retry."); }
  if ([...form.keys()].some((key) => !["file", "requestKey"].includes(key)) || form.getAll("file").length !== 1 || form.getAll("requestKey").length !== 1) throw new WorkspaceAccessError(400, "Provide one photo and its upload request key.");
  const file = form.get("file"); if (!file || typeof file === "string" || file.size < 1 || file.size > maximumBytes) throw new WorkspaceAccessError(400, "Choose a PNG or JPEG photo up to 10 MiB.");
  return { requestKey: form.get("requestKey"), filename: file.name, contentType: file.type, bytes: Buffer.from(await file.arrayBuffer()) };
}
