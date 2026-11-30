import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";

export class AuthError extends Error {
  constructor(public readonly status: 401 | 403, message = "Access denied.") {
    super(message);
    this.name = "AuthError";
  }
}

export type PlatformSession = NonNullable<Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>>;

export async function requireSession(requestHeaders?: Headers): Promise<PlatformSession> {
  const currentHeaders = requestHeaders ?? await headers();
  const session = await getAuth().api.getSession({
    headers: currentHeaders,
    query: { disableCookieCache: true },
  });
  if (!session) throw new AuthError(401, "Sign in to continue.");
  if (!session.user.emailVerified || session.user.banned || !["seller", "admin"].includes(session.user.role ?? "")) {
    throw new AuthError(403, "A verified account with an authorised role is required.");
  }
  return session;
}

export async function requireSellerSession(requestHeaders?: Headers): Promise<PlatformSession> {
  const session = await requireSession(requestHeaders);
  if (session.user.role !== "seller") throw new AuthError(403);
  return session;
}

export async function requireAdminSession(requestHeaders?: Headers): Promise<PlatformSession> {
  const session = await requireSession(requestHeaders);
  if (session.user.role !== "admin") throw new AuthError(403);
  return session;
}

async function requirePageRole(role: "seller" | "admin") {
  let session: PlatformSession;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof AuthError && error.status === 401) redirect("/sign-in");
    if (error instanceof AuthError) redirect("/verify-email");
    throw error;
  }
  if (session.user.role !== role) redirect(role === "admin" ? "/dashboard" : "/admin");
  return session;
}

export const requireSellerPage = () => requirePageRole("seller");
export const requireAdminPage = () => requirePageRole("admin");

export function authErrorResponse(error: unknown): Response {
  if (error instanceof AuthError) {
    return Response.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  // Database/configuration details are never returned to the client.
  return Response.json({ error: "The service is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
