import { ForgotPasswordForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata = { title: "Reset your password | DoodleFleet" };

export default function ForgotPasswordPage() {
  return <AuthShell title="Forgot your password?" description="Enter your account email and we will send you a link to choose a new password."><ForgotPasswordForm /></AuthShell>;
}
