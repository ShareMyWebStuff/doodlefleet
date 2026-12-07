"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { safeInvitationReturnTo, safeSignInReturnTo } from "@/lib/auth/return-to";

const inputClassName = "mt-2 h-12 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground disabled:opacity-60";
const textLinkClassName = "rounded-sm font-medium text-primary underline underline-offset-4 hover:text-primary-hover";

type AuthError = { code?: string; status?: number } | null;

function authHref(path: string, returnTo: string) {
  if (returnTo === "/dashboard") return path;
  return `${path}${path.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(returnTo)}`;
}

function errorMessage(error: AuthError, fallback: string) {
  if (error?.status === 429) return "Too many attempts. Please wait a little before trying again.";
  switch (error?.code) {
    case "EMAIL_NOT_VERIFIED": return "Please verify your email before signing in. You can request a new verification email below.";
    case "INVALID_EMAIL_OR_PASSWORD": return "The email or password is incorrect.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL": return "We could not create this account. Try signing in or resetting your password.";
    case "PASSWORD_TOO_SHORT": return "Use at least 10 characters for your password.";
    case "PASSWORD_TOO_LONG": return "Use no more than 128 characters for your password.";
    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED": return "This link is invalid or has expired. Please request a new one.";
    default: return fallback;
  }
}

function Message({ error, success, errorId = "auth-error" }: { error?: string; success?: string; errorId?: string }) {
  return (
    <>
      {error && <p id={errorId} role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm leading-relaxed text-destructive">{error}</p>}
      {success && <p role="status" className="rounded-lg bg-success px-4 py-3 text-sm leading-relaxed text-success-foreground">{success}</p>}
    </>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={busy} aria-busy={busy} className="h-12 w-full gap-2 text-base">
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </Button>
  );
}

function GoogleSignIn({ enabled, returnTo }: { enabled: boolean; returnTo: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!enabled) return null;

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      const result = await authClient.signIn.social({ provider: "google", callbackURL: returnTo, errorCallbackURL: authHref("/sign-in?error=oauth", returnTo) });
      if (result.error) {
        setError("Google sign-in could not start. Please try again or use email instead.");
        setBusy(false);
      }
    } catch {
      setError("Google sign-in could not start. Please try again or use email instead.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Button type="button" variant="outline" onClick={signIn} disabled={busy} aria-busy={busy} className="h-12 w-full border-input text-base">
        {busy ? "Opening Google…" : "Continue with Google"}
      </Button>
      <Message error={error} errorId="google-auth-error" />
      <p className="flex items-center gap-3 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">or use email</p>
    </div>
  );
}

export function SignInForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = safeSignInReturnTo(searchParams.get("returnTo"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNeedsVerification(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.signIn.email({ email: String(data.get("email")).trim(), password: String(data.get("password")), callbackURL: returnTo });
      if (result.error) {
        setError(errorMessage(result.error, "We could not sign you in. Please try again."));
        setNeedsVerification(result.error.code === "EMAIL_NOT_VERIFIED");
      } else {
        router.replace(returnTo);
        router.refresh();
        return;
      }
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-5">
      <GoogleSignIn enabled={googleEnabled} returnTo={returnTo} />
      <form onSubmit={submit} className="space-y-5" aria-describedby={error ? "auth-error" : undefined}>
        <label className="block text-sm font-medium" htmlFor="email">Email
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} className={inputClassName} />
        </label>
        <label className="block text-sm font-medium" htmlFor="password">Password
          <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={128} disabled={busy} className={inputClassName} />
        </label>
        <Message error={error || (searchParams.has("error") ? "Sign-in could not be completed. Please try again." : "")} success={searchParams.get("reset") === "success" ? "Your password has been reset. Sign in with your new password." : undefined} />
        <p role="status" aria-live="polite" aria-atomic="true" className="text-sm">{busy ? "Signing in..." : ""}</p>
        <SubmitButton busy={busy}>Log in</SubmitButton>
      </form>
      <div className="flex flex-wrap justify-between gap-3 text-sm">
        <Link href="/forgot-password" className={textLinkClassName}>Forgot your password?</Link>
        <Link href={authHref("/sign-up", returnTo)} className={textLinkClassName}>Create an account</Link>
      </div>
      {needsVerification && <p className="text-sm"><Link href={authHref("/verify-email", returnTo)} className={textLinkClassName}>Resend verification email</Link></p>}
    </div>
  );
}

export function SignUpForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = safeInvitationReturnTo(searchParams.get("returnTo"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.signUp.email({ name: String(data.get("name")).trim(), email: String(data.get("email")).trim(), password: String(data.get("password")), callbackURL: returnTo });
      if (result.error) setError(errorMessage(result.error, "We could not create your account. Please try again."));
      else {
        router.replace(authHref("/verify-email", returnTo));
        router.refresh();
        return;
      }
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-5">
      <GoogleSignIn enabled={googleEnabled} returnTo={returnTo} />
      <form onSubmit={submit} className="space-y-5" aria-describedby={error ? "auth-error" : undefined}>
        <label className="block text-sm font-medium" htmlFor="name">Your name
          <input id="name" name="name" autoComplete="name" required minLength={1} maxLength={100} disabled={busy} className={inputClassName} />
        </label>
        <label className="block text-sm font-medium" htmlFor="email">Email
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} className={inputClassName} />
        </label>
        <label className="block text-sm font-medium" htmlFor="password">Password
          <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} aria-describedby="password-help" disabled={busy} className={inputClassName} />
        </label>
        <p id="password-help" className="text-sm text-muted-foreground">Use 10–128 characters. A long, unique passphrase works well.</p>
        <Message error={error} />
        <SubmitButton busy={busy}>Create your account</SubmitButton>
      </form>
      <p className="text-center text-sm text-muted-foreground">Already have an account? <Link href={authHref("/sign-in", returnTo)} className={textLinkClassName}>Log in</Link></p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSent(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.requestPasswordReset({ email: String(data.get("email")).trim(), redirectTo: "/reset-password" });
      if (result.error) setError(errorMessage(result.error, "We could not process this request. Please try again later."));
      else setSent(true);
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5" aria-describedby={error ? "auth-error" : undefined}>
      <label className="block text-sm font-medium" htmlFor="email">Email
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} className={inputClassName} />
      </label>
      <Message error={error} success={sent ? "If an account exists for that email, a password reset link is on its way. Check your inbox and spam folder." : undefined} />
      <SubmitButton busy={busy}>Send reset link</SubmitButton>
      <p className="text-center text-sm"><Link href="/sign-in" className={textLinkClassName}>Back to log in</Link></p>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const invalid = !token || searchParams.has("error");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid || !token) return;
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    if (data.get("password") !== data.get("confirmPassword")) {
      setError("The passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      const result = await authClient.resetPassword({ token, newPassword: String(data.get("password")) });
      if (result.error) setError(errorMessage(result.error, "We could not reset your password. Please request a new link and try again."));
      else {
        router.replace("/sign-in?reset=success");
        router.refresh();
        return;
      }
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  if (invalid) return (
    <div className="space-y-5">
      <Message error="This reset link is missing, invalid, or has expired. Please request a new one." />
      <Button asChild className="h-12 w-full text-base"><Link href="/forgot-password">Request a new reset link</Link></Button>
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-5" aria-describedby={error ? "auth-error" : undefined}>
      <label className="block text-sm font-medium" htmlFor="password">New password
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} aria-describedby="password-help" disabled={busy} className={inputClassName} />
      </label>
      <p id="password-help" className="text-sm text-muted-foreground">Use 10–128 characters and choose a password you do not use elsewhere.</p>
      <label className="block text-sm font-medium" htmlFor="confirm-password">Confirm new password
        <input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} disabled={busy} className={inputClassName} />
      </label>
      <Message error={error} />
      <SubmitButton busy={busy}>Reset password</SubmitButton>
    </form>
  );
}

export function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const returnTo = safeInvitationReturnTo(searchParams.get("returnTo"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSent(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.sendVerificationEmail({ email: String(data.get("email")).trim(), callbackURL: returnTo });
      if (result.error) setError(errorMessage(result.error, "We could not process this request. Please try again later."));
      else setSent(true);
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5" aria-describedby={error ? "auth-error" : undefined}>
      <Message error={error || (searchParams.has("error") ? "The verification link is invalid or has expired. Request a new one below." : "")} success={sent ? "If this account needs verification, we have sent a new link. Check your inbox and spam folder." : undefined} />
      <label className="block text-sm font-medium" htmlFor="email">Email
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} className={inputClassName} />
      </label>
      <SubmitButton busy={busy}>Resend verification email</SubmitButton>
      <p className="text-center text-sm"><Link href={authHref("/sign-in", returnTo)} className={textLinkClassName}>Already verified? Log in</Link></p>
    </form>
  );
}
