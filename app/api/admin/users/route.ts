import { listAdminUsers } from "@/lib/auth/admin";
import { authErrorResponse } from "@/lib/auth/session";

export async function GET(request: Request) {
  try {
    return Response.json({ users: await listAdminUsers(request.headers) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return authErrorResponse(error);
  }
}
