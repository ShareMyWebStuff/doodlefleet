import { requireSession } from "@/lib/auth/session";
import { assignedClientWorkApiError } from "@/lib/assigned-client-work/http";
import { getAssignedClientWorkService } from "@/lib/assigned-client-work/runtime";

type Context = { params: Promise<{ exportId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const file = await getAssignedClientWorkService().download(user, (await context.params).exportId);
    return new Response(new Uint8Array(file.bytes), { headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.bytes.byteLength),
      "Content-Disposition": `attachment; filename="${file.filename.replace(/[^a-zA-Z0-9._-]/gu, "_")}"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Vary: "Cookie",
    } });
  } catch (error) { return assignedClientWorkApiError(error); }
}
