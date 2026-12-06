"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const result = await authClient.signOut();
      if (result.error) setError("We could not sign you out. Please try again.");
      else {
        router.replace("/sign-in");
        router.refresh();
        return;
      }
    } catch {
      setError("We could not reach DoodleFleet. Please try again.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button type="button" variant="outline" className="h-11 border-input px-4" disabled={busy} aria-busy={busy} onClick={signOut}>{busy ? "Signing out…" : "Sign out"}</Button>
      {error && <p role="alert" className="max-w-xs text-right text-sm text-destructive">{error}</p>}
    </div>
  );
}
