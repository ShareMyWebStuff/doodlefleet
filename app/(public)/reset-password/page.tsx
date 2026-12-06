import { Suspense } from "react";

import { ResetPasswordForm } from "@/components/auth/auth-forms";
import { AuthFormLoading, AuthShell } from "@/components/auth/auth-shell";

export const metadata = { title: "Choose a new password | DoodleFleet" };

export default function ResetPasswordPage() {
  return <AuthShell title="A fresh start" description="Choose a new password for your DoodleFleet account."><Suspense fallback={<AuthFormLoading />}><ResetPasswordForm /></Suspense></AuthShell>;
}
