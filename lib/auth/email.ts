import "server-only";

import { Resend } from "resend";
import { requiredEnvironment } from "@/lib/env";
import type { AuthEmail } from "@/lib/auth/config";

export async function sendAuthEmail(message: AuthEmail): Promise<void> {
  const resend = new Resend(requiredEnvironment("RESEND_API_KEY"));
  Object.defineProperty(resend, "debug", { value: false });
  const { error } = await resend.emails.send({
    from: requiredEnvironment("RESEND_FROM_EMAIL"),
    ...message,
  });
  // Never log the link, token, recipient, API key, or provider response body.
  if (error) throw new Error("DoodleFleet could not send the authentication email.");
}
