import "server-only";
import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { getSupplierFallbackService } from "./runtime";

export async function supplierFallbackRoute<P extends Record<string, string>>(
  request: Request,
  context: { params: Promise<P> },
  work: (service: ReturnType<typeof getSupplierFallbackService>, actor: WorkspaceActor, params: P, body: unknown) => Promise<unknown>,
  write = false,
) {
  try {
    const { user } = await requireSession(request.headers);
    if (write) requireSameOrigin(request);
    const params = await context.params;
    const body = write ? await readJson(request, 96_000) : undefined;
    return privateJson(await work(getSupplierFallbackService(), user, params, body));
  } catch (error) { return workspaceApiError(error); }
}
