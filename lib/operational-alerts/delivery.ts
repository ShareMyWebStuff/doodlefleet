import "server-only";
import { Resend } from "resend";
import { requiredEnvironment } from "@/lib/env";
import type { OperationalNotificationAdapter } from "./policy";

const rejected = new Set(["invalid_idempotency_key", "validation_error", "missing_api_key", "restricted_api_key", "invalid_api_key", "not_found", "method_not_allowed", "invalid_attachment", "invalid_from_address", "invalid_access", "invalid_parameter", "invalid_region", "missing_required_field", "monthly_quota_exceeded", "daily_quota_exceeded", "security_error"]);

/** Transactional messages contain only an authenticated internal alert link.
 * A provider rejection is a known failure; a lost response remains unknown.
 * Provider bodies, addresses and transport exceptions are never logged. */
export function createOperationalEmailAdapter(): OperationalNotificationAdapter {
  return {
    async send(message) {
      if (!process.env.RESEND_API_KEY?.trim() || !process.env.RESEND_FROM_EMAIL?.trim()) return { outcome: "failed" };
      const resend = new Resend(requiredEnvironment("RESEND_API_KEY"));
      // The pinned SDK reads RESEND_DEBUG globally and otherwise logs raw
      // provider bodies. Disable its per-instance diagnostic flag without
      // changing process environment shared by simultaneous requests.
      Object.defineProperty(resend, "debug", { value: false });
      try {
        const result = await resend.emails.send({ from: requiredEnvironment("RESEND_FROM_EMAIL"), to: message.recipient.email, subject: message.subject, text: message.text }, { idempotencyKey: message.idempotencyKey, signal: AbortSignal.timeout(25_000) });
        // Resend also wraps thrown fetch/JSON errors in application_error.
        // Only an explicit known rejection proves no message was accepted.
        if (result.error) return { outcome: rejected.has(result.error.name) && !(result.error.statusCode !== null && (result.error.statusCode >= 500 || result.error.statusCode === 429)) ? "failed" : "unknown" };
        return { outcome: result.data?.id ? "sent" : "unknown" };
      } catch { return { outcome: "unknown" }; }
    },
  };
}
