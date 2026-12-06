// Pure composition for the application, schema CLI, and isolated tests.
// Runtime environment secrets are read only in the server-only lib/auth entry.
import type { PrismaClient } from "@/generated/prisma/client";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

export type AuthEmail = { to: string; subject: string; text: string };

export type AuthConfiguration = {
  database: PrismaClient;
  baseURL: string;
  secret: string;
  sendEmail: (message: AuthEmail) => Promise<void>;
  google?: { clientId: string; clientSecret: string };
  trustRailwayProxy?: boolean;
};

const accessControl = createAccessControl(defaultStatements);

// No impersonation, role changes, account creation/deletion, bans, or session
// administration are exposed to platform admins. Promotion is operator-only.
export const platformRoles = {
  admin: accessControl.newRole({ user: ["list"], session: [] }),
  seller: accessControl.newRole({ user: [], session: [] }),
};

export function createDoodleFleetAuth(config: AuthConfiguration) {
  return betterAuth({
    appName: "DoodleFleet",
    database: prismaAdapter(config.database, { provider: "postgresql" }),
    baseURL: config.baseURL,
    secret: config.secret,
    trustedOrigins: [config.baseURL],
    // Authentication errors may carry provider responses, email addresses or
    // database parameters. Surface bounded API errors rather than raw SDK logs.
    logger: { disabled: true },
    advanced: {
      ipAddress: {
        // Railway's public HTTP edge replaces X-Real-IP. Never accept an
        // arbitrary forwarded chain or enable this for a directly exposed app.
        ipAddressHeaders: config.trustRailwayProxy ? ["x-real-ip"] : [],
      },
    },
    onAPIError: { errorURL: `${config.baseURL}/verify-email` },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (["/sign-up/email", "/update-user"].includes(context.path ?? "") && context.body) {
          // Mutate the parsed body: returning an omitted key in a new body
          // lets Better Auth's context merge restore the original value.
          delete context.body.role;
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await config.sendEmail({
          to: user.email,
          subject: "Reset your DoodleFleet password",
          text: `Reset your password using this link:\n\n${url}\n\nThis link expires in one hour. If you did not request it, you can ignore this email.`,
        });
      },
      customSyntheticUser: ({ coreFields, id }) => ({
        ...coreFields,
        id,
        role: "seller",
        banned: false,
        banReason: null,
        banExpires: null,
      }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user, url }) => {
        await config.sendEmail({
          to: user.email,
          subject: "Verify your DoodleFleet email",
          text: `Verify your email to finish setting up DoodleFleet:\n\n${url}\n\nThis link expires in one hour. If you did not create an account, you can ignore this email.`,
        });
      },
    },
    socialProviders: config.google ? { google: config.google } : {},
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
        allowDifferentEmails: false,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-up/email": { window: 60, max: 5 },
        "/sign-in/email": { window: 60, max: 10 },
        "/request-password-reset": { window: 60, max: 3 },
        "/send-verification-email": { window: 60, max: 3 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Applied to credential and social account creation. Never trust a
          // submitted role or provider profile for platform privileges.
          before: async (user) => ({ data: { ...user, role: "seller" } }),
        },
      },
    },
    plugins: [
      admin({
        defaultRole: "seller",
        adminRoles: ["admin"],
        ac: accessControl,
        roles: platformRoles,
      }),
    ],
  });
}

export type DoodleFleetAuth = ReturnType<typeof createDoodleFleetAuth>;
