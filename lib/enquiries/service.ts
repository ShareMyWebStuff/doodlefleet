import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { PrismaClient } from "@/generated/prisma/client";
import { validateEnquiry, type EnquiryFieldErrors } from "@/lib/enquiries/validation";

const windowMilliseconds = 15 * 60 * 1000;

export class EnquiryValidationError extends Error {
  constructor(readonly fieldErrors: EnquiryFieldErrors) {
    super("Please check the highlighted fields.");
    this.name = "EnquiryValidationError";
  }
}

export class EnquiryRateLimitError extends Error {
  constructor(readonly retryAfter: number) {
    super("We have received several enquiries. Please wait a little before sending another.");
    this.name = "EnquiryRateLimitError";
  }
}

export function createEnquiryService(database: PrismaClient, options: {
  fingerprintSecret: string;
  trustRailwayProxy: boolean;
}) {
  if (options.fingerprintSecret.length < 32) throw new Error("Enquiry fingerprint configuration is missing.");

  const fingerprint = (scope: "email" | "ip", value: string) => createHmac("sha256", options.fingerprintSecret)
    .update(`peppypress-enquiry:${scope}:${value}`).digest("hex");

  return {
    async submit(input: unknown, headers: Headers): Promise<void> {
      const result = validateEnquiry(input);
      if (!result.success) throw new EnquiryValidationError(result.fieldErrors);
      const data = result.data;
      const keys = [fingerprint("email", data.email)];
      const clientIP = options.trustRailwayProxy ? headers.get("x-real-ip")?.trim() : undefined;
      if (clientIP && isIP(clientIP)) {
        // URL normalises equivalent IPv6 spellings before the keyed hash.
        const normalised = isIP(clientIP) === 6 ? new URL(`http://[${clientIP}]/`).hostname : clientIP;
        keys.push(fingerprint("ip", normalised));
      }
      // A consistent row-lock order avoids deadlocks when buckets overlap.
      keys.sort();

      await database.$transaction(async (transaction) => {
        await transaction.enquiryRateLimit.deleteMany({
          where: { windowStartedAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
        });
        for (const key of keys) {
          // This atomic, parameterised UPSERT is intentionally SQL: a separate
          // read/count/write would let parallel anonymous requests bypass limits.
          const accepted = await transaction.$queryRaw<{ count: number }[]>`
            INSERT INTO enquiry_rate_limits (key, count, window_started_at)
            VALUES (${key}, 1, NOW())
            ON CONFLICT (key) DO UPDATE SET
              count = CASE WHEN enquiry_rate_limits.window_started_at <= NOW() - INTERVAL '15 minutes'
                THEN 1 ELSE enquiry_rate_limits.count + 1 END,
              window_started_at = CASE WHEN enquiry_rate_limits.window_started_at <= NOW() - INTERVAL '15 minutes'
                THEN NOW() ELSE enquiry_rate_limits.window_started_at END
            WHERE enquiry_rate_limits.window_started_at <= NOW() - INTERVAL '15 minutes'
              OR enquiry_rate_limits.count < 3
            RETURNING count
          `;
          if (!accepted.length) {
            const bucket = await transaction.enquiryRateLimit.findUnique({ where: { key } });
            const retryAfter = Math.max(1, Math.ceil(((bucket?.windowStartedAt.getTime() ?? Date.now()) + windowMilliseconds - Date.now()) / 1000));
            throw new EnquiryRateLimitError(retryAfter);
          }
        }
        await transaction.shopEnquiry.create({ data });
      });
    },
  };
}
