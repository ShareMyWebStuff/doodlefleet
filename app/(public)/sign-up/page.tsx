import { Suspense } from "react";
import { connection } from "next/server";

import { SignUpForm } from "@/components/auth/auth-forms";
import { AuthFormLoading, AuthShell } from "@/components/auth/auth-shell";
import { isGoogleConfigured } from "@/lib/auth";

export const metadata = { title: "Create an account | DoodleFleet" };

async function SignUpContent() {
  await connection();
  return <SignUpForm googleEnabled={isGoogleConfigured()} />;
}

export default function SignUpPage() {
  return (
    <AuthShell title="Start with a little pep" description="Create your seller account and verify your email to get started.">
      <Suspense fallback={<AuthFormLoading />}><SignUpContent /></Suspense>
    </AuthShell>
  );
}
