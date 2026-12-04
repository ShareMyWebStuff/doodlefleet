"use client";

import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2, ChevronDown, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";

type FieldName = "name" | "email" | "stage" | "shopUrl" | "message";
type FieldErrors = Partial<Record<FieldName, string>>;

const fieldNames: FieldName[] = ["name", "email", "stage", "shopUrl", "message"];
const inputClassName =
  "mt-2 min-h-12 w-full scroll-m-6 rounded-lg border border-input bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground disabled:opacity-60 aria-invalid:border-destructive";

function readFieldErrors(value: unknown): FieldErrors {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(fieldNames.flatMap((name) => {
    const message = (value as Record<string, unknown>)[name];
    return typeof message === "string" ? [[name, message]] : [];
  }));
}

export function EnquiryForm({ available = true }: { available?: boolean }) {
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const errorRef = useRef<HTMLParagraphElement>(null);
  const successRef = useRef<HTMLDivElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !available) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setPending(true);
    setError("");
    setFieldErrors({});

    let validationErrors: FieldErrors = {};
    let accepted = false;
    try {
      const response = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name: String(values.get("name") ?? "").trim(),
          email: String(values.get("email") ?? "").trim(),
          stage: String(values.get("stage") ?? ""),
          shopUrl: String(values.get("shopUrl") ?? "").trim(),
          message: String(values.get("message") ?? "").trim(),
          website: String(values.get("website") ?? ""),
        }),
      });
      const result: unknown = await response.json().catch(() => null);
      const body = result && typeof result === "object" ? result as Record<string, unknown> : {};

      if (response.status === 201 && body.success === true) {
        accepted = true;
        setSaved(true);
      } else {
        validationErrors = readFieldErrors(body.fieldErrors);
        setFieldErrors(validationErrors);
        setError(typeof body.error === "string"
          ? body.error
          : response.status === 429
            ? "You have sent several enquiries recently. Please wait before trying again."
            : "Your enquiry could not be saved right now. Please try again later.");
      }
    } catch {
      setError("We could not confirm your enquiry was saved. Please check your connection and try again.");
    } finally {
      setPending(false);
    }

    requestAnimationFrame(() => {
      if (accepted) {
        successRef.current?.focus();
        return;
      }
      const firstInvalidField = fieldNames.find((name) => validationErrors[name]);
      const input = firstInvalidField ? form.elements.namedItem(firstInvalidField) : null;
      if (input instanceof HTMLElement) input.focus();
      else errorRef.current?.focus();
    });
  }

  function fieldError(name: FieldName) {
    return fieldErrors[name]
      ? <p id={`enquiry-${name}-error`} className="mt-2 text-sm leading-relaxed text-destructive">{fieldErrors[name]}</p>
      : null;
  }

  if (!available) {
    return (
      <div role="status" className="rounded-xl border bg-muted p-6 text-foreground">
        <h3 className="text-lg font-semibold">Enquiries are temporarily unavailable</h3>
        <p className="mt-2 text-base leading-relaxed text-muted-foreground">We cannot accept enquiries through the form right now. Please try again later.</p>
      </div>
    );
  }

  if (saved) {
    return (
      <div ref={successRef} tabIndex={-1} role="status" className="rounded-xl bg-success p-6 text-success-foreground">
        <CheckCircle2 className="mb-4 size-7" aria-hidden="true" />
        <h3 className="text-xl font-semibold">Your enquiry has been saved.</h3>
        <p className="mt-3 text-base leading-relaxed">We’ll use these details to plan the next conversation.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} aria-label="Tell us about your shop" aria-busy={pending} className="space-y-5">
      {error && <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm leading-relaxed text-destructive">{error}</p>}

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="enquiry-name" className="text-sm font-medium">Your name</label>
          <input id="enquiry-name" name="name" autoComplete="name" required minLength={1} maxLength={100} disabled={pending} aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? "enquiry-name-error" : undefined} className={inputClassName} />
          {fieldError("name")}
        </div>
        <div>
          <label htmlFor="enquiry-email" className="text-sm font-medium">Email address</label>
          <input id="enquiry-email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={pending} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? "enquiry-email-error" : undefined} className={inputClassName} />
          {fieldError("email")}
        </div>
      </div>

      <div>
        <label htmlFor="enquiry-stage" className="text-sm font-medium">Where are you now?</label>
        <div className="relative mt-2">
          <select id="enquiry-stage" name="stage" defaultValue="" required disabled={pending} aria-invalid={Boolean(fieldErrors.stage)} aria-describedby={fieldErrors.stage ? "enquiry-stage-error" : undefined} className={`${inputClassName} mt-0 appearance-none pr-10`}>
            <option value="" disabled>Choose your starting point</option>
            <option value="starting">Starting a shop</option>
            <option value="existing">Improving an existing shop</option>
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        </div>
        {fieldError("stage")}
      </div>

      <div>
        <label htmlFor="enquiry-shopUrl" className="text-sm font-medium">Shop URL <span className="font-normal text-muted-foreground">(optional)</span></label>
        <input id="enquiry-shopUrl" name="shopUrl" type="url" autoComplete="url" placeholder="https://" pattern="https?://.+" title="Use a URL beginning with https:// or http://" maxLength={2048} disabled={pending} aria-invalid={Boolean(fieldErrors.shopUrl)} aria-describedby={`enquiry-shopUrl-help${fieldErrors.shopUrl ? " enquiry-shopUrl-error" : ""}`} className={inputClassName} />
        <p id="enquiry-shopUrl-help" className="mt-2 text-sm text-muted-foreground">Already selling? You can share a link to your shop.</p>
        {fieldError("shopUrl")}
      </div>

      <div>
        <label htmlFor="enquiry-message" className="text-sm font-medium">What would you like help with?</label>
        <textarea id="enquiry-message" name="message" required minLength={20} maxLength={2000} rows={5} disabled={pending} aria-invalid={Boolean(fieldErrors.message)} aria-describedby={`enquiry-message-help${fieldErrors.message ? " enquiry-message-error" : ""}`} className={`${inputClassName} min-h-36 resize-y`} />
        <p id="enquiry-message-help" className="mt-2 text-sm text-muted-foreground">A little about your idea, your products and the support you need. Use 20–2,000 characters.</p>
        {fieldError("message")}
      </div>

      <div hidden aria-hidden="true">
        <label htmlFor="enquiry-website">Leave this field blank</label>
        <input id="enquiry-website" name="website" tabIndex={-1} autoComplete="off" disabled={pending} />
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">We’ll use these details to respond to your enquiry. Please don’t include passwords or payment details.</p>
      <Button type="submit" style={{ scrollMargin: "1.5rem" }} disabled={pending} className="min-h-12 w-full gap-2 whitespace-normal px-5 py-3 text-base">
        {pending && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {pending ? "Saving your enquiry…" : "Tell us about your shop"}
      </Button>
    </form>
  );
}
