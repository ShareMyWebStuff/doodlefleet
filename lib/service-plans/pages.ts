import "server-only";

import { notFound, redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { ServicePlanError } from "@/lib/service-plans/access";

export async function requireServicePlanPage() {
  try { return await requireSession(); }
  catch (error) {
    if (error instanceof AuthError && error.status === 401) redirect("/sign-in");
    if (error instanceof AuthError || error instanceof ServicePlanError) notFound();
    throw error;
  }
}
