import "server-only";

import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";

export async function requireWorkspacePageSession() {
  try {
    return await requireSession();
  } catch (error) {
    if (error instanceof AuthError) redirect(error.status === 401 ? "/sign-in" : "/verify-email");
    throw error;
  }
}
