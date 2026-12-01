import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { workspaceApiError } from "@/lib/workspaces/http";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    const search = new URL(request.url).searchParams;
    const filters = Object.fromEntries([...new Set(search.keys())].map((key) => {
      const values = search.getAll(key);
      return [key, values.length === 1 ? values[0] : values];
    }));
    return privateJson(await createApprovalRepository(getDatabase()).list(user, (await context.params).workspaceId, filters));
  } catch (error) { return workspaceApiError(error); }
}
