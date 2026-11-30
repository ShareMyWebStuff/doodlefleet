"use client";

import { useActionState } from "react";

import { createListingAction } from "@/app/(seller)/dashboard/actions";
import { Button } from "@/components/ui/button";

type CreateListingState = { error?: string; success?: boolean };

export function CreateListingForm() {
  const [state, action, pending] = useActionState<CreateListingState, FormData>(async (_previous, formData) => {
    try {
      return await createListingAction(formData);
    } catch {
      return { error: "We could not create your listing. Check that you are signed in and try again." };
    }
  }, {});

  return (
    <form action={action} className="mt-5 space-y-4" aria-describedby={state.error ? "create-listing-error" : undefined}>
      <label htmlFor="listing-title" className="block text-sm font-medium">Listing title
        <input id="listing-title" name="title" required maxLength={200} disabled={pending} className="mt-2 h-12 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground disabled:opacity-60" />
      </label>
      {state.error && <p id="create-listing-error" role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.success && <p role="status" className="rounded-lg bg-success p-3 text-sm text-success-foreground">Your draft listing has been created.</p>}
      <Button type="submit" disabled={pending} aria-busy={pending} className="h-11 px-5 text-sm">{pending ? "Creating…" : "Create draft listing"}</Button>
    </form>
  );
}
