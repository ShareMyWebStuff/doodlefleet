import { Suspense } from "react";
import { connection } from "next/server";

import { SignInForm } from "@/components/auth/auth-forms";
import { AuthFormLoading, AuthShell } from "@/components/auth/auth-shell";
import { isGoogleConfigured } from "@/lib/auth";

export const metadata = { title: "Log in | PeppyPress" };

async function SignInContent() {
  await connection();
  return <SignInForm googleEnabled={isGoogleConfigured()} />;
}

export default function SignInPage() {
  return (
    <AuthShell title="Welcome back" description="Log in to your PeppyPress account.">
      <Suspense fallback={<AuthFormLoading />}><SignInContent /></Suspense>
    </AuthShell>
  );
}
