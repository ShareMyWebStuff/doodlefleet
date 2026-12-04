import { requireSession } from "@/lib/auth/session";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { socialPostApiError } from "@/lib/social-posts/http";
type Context = { params: Promise<{ workspaceId: string; entryId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, entryId } = await context.params;
    const pack = await getSocialPostService().downloadPack(user, workspaceId, entryId);
    return new Response(new Uint8Array(pack.bytes), { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="approved-social-post.zip"', "Content-Length": String(pack.bytes.byteLength), "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", Vary: "Cookie" } });
  } catch (error) { return socialPostApiError(error); }
}
