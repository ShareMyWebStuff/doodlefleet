import "server-only";

import { authOrigin, requiredEnvironment } from "@/lib/env";

export function enquiryConfiguration() {
  requiredEnvironment("DATABASE_URL");
  const fingerprintSecret = requiredEnvironment("BETTER_AUTH_SECRET");
  if (fingerprintSecret.length < 32) throw new Error("An enquiry fingerprint key is not configured.");
  return {
    origin: authOrigin(),
    fingerprintSecret,
    trustRailwayProxy: process.env.AUTH_TRUST_RAILWAY_PROXY === "true",
  };
}

/** Configuration availability only; a failed database write still returns 503. */
export function enquiriesConfigured(): boolean {
  try {
    enquiryConfiguration();
    return true;
  } catch {
    return false;
  }
}
