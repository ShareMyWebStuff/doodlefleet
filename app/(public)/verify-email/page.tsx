import { Suspense } from "react";

import { VerifyEmailForm } from "@/components/auth/auth-forms";
import { AuthFormLoading, AuthShell } from "@/components/auth/auth-shell";

export const metadata = { title: "Verify your email | DoodleFleet" };

export default function VerifyEmailPage() {
  return <AuthShell title="Check your inbox" description="Open the verification link in your email to activate your account. Need another link? Enter your email below."><Suspense fallback={<AuthFormLoading />}><VerifyEmailForm /></Suspense></AuthShell>;
}
