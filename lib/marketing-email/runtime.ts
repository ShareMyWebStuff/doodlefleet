import "server-only";
import { getDatabase } from "@/lib/db";
import { authOrigin } from "@/lib/env";
import { sendAuthEmail } from "@/lib/auth/email";
import { createMarketingEmailCrypto } from "./crypto";
import { createMarketingEmailService } from "./service";
import { createMarketingEmailWorker } from "./worker";
import { configuredMarketingEmailProviders } from "./provider";
export function getMarketingEmailService() { return createMarketingEmailService({ database: getDatabase(), crypto: createMarketingEmailCrypto({ encryptionKey: process.env.MARKETING_EMAIL_ENCRYPTION_KEY ?? "", suppressionKey: process.env.MARKETING_EMAIL_SUPPRESSION_KEY ?? "" }), baseURL: authOrigin(), sendConfirmationEmail: sendAuthEmail, fromAddress: process.env.RESEND_FROM_EMAIL ?? "", trustRailwayProxy: process.env.AUTH_TRUST_RAILWAY_PROXY === "true" }); }
export function getMarketingEmailWorker({ database = getDatabase() } = {}) { return createMarketingEmailWorker({ database, crypto: createMarketingEmailCrypto({ encryptionKey: process.env.MARKETING_EMAIL_ENCRYPTION_KEY ?? "", suppressionKey: process.env.MARKETING_EMAIL_SUPPRESSION_KEY ?? "" }), baseURL: authOrigin(), providers: configuredMarketingEmailProviders(), fromAddress: process.env.RESEND_FROM_EMAIL ?? "" }); }
