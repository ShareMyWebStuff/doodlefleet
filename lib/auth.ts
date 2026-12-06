import "server-only";

import { getDatabase } from "@/lib/db";
import { authOrigin, ConfigurationError, requiredEnvironment } from "@/lib/env";
import { createDoodleFleetAuth, type DoodleFleetAuth } from "@/lib/auth/config";
import { sendAuthEmail } from "@/lib/auth/email";

let instance: DoodleFleetAuth | undefined;

export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function getAuth(): DoodleFleetAuth {
  if (!instance) {
    const secret = requiredEnvironment("BETTER_AUTH_SECRET");
    if (secret.length < 32) throw new ConfigurationError("BETTER_AUTH_SECRET must contain at least 32 random characters.");
    instance = createDoodleFleetAuth({
      database: getDatabase(),
      baseURL: authOrigin(),
      secret,
      sendEmail: sendAuthEmail,
      trustRailwayProxy: process.env.AUTH_TRUST_RAILWAY_PROXY === "true",
      google: isGoogleConfigured()
        ? { clientId: requiredEnvironment("GOOGLE_CLIENT_ID"), clientSecret: requiredEnvironment("GOOGLE_CLIENT_SECRET") }
        : undefined,
    });
  }
  return instance;
}
