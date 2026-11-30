import "server-only";

import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { requireAdminSession } from "@/lib/auth/session";

export async function listAdminUsers(requestHeaders?: Headers) {
  const currentHeaders = requestHeaders ?? await headers();
  await requireAdminSession(currentHeaders);
  const result = await getAuth().api.listUsers({
    headers: currentHeaders,
    query: { limit: 50, sortBy: "createdAt", sortDirection: "desc" },
  });
  return result.users.map(({ id, name, email, role, emailVerified }) => ({ id, name, email, role, emailVerified }));
}
