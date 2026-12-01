import "server-only";

import { notFound, redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { requireIntakeAccess, ServiceDeskError } from "@/lib/service-desk/access";

export async function requireIntakePage() {
  try {
    const session = await requireSession();
    await requireIntakeAccess(getDatabase(), session.user);
    return session;
  } catch (error) {
    if (error instanceof AuthError && error.status === 401) redirect("/sign-in");
    if (error instanceof AuthError || error instanceof ServiceDeskError) notFound();
    throw error;
  }
}
