import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db } from "@/lib/db";
import { settings } from "./settings";
import { hashPassword, verifyPassword } from "./password";

let instance: ReturnType<typeof createAuth> | undefined;
function createAuth() {
  const config = settings();
  return betterAuth({
    secret: config.secret,
    baseURL: config.origin,
    trustedOrigins: [config.origin],
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(hash, password),
      },
    },
    session: {
      expiresIn: 60 * 60 * 24,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    user: {
      additionalFields: {
        role: { type: "string", defaultValue: "PARENT", input: false },
      },
    },
    advanced: {
      useSecureCookies: config.secure,
      cookiePrefix: "synyp",
      ipAddress: { disableIpTracking: true },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => ({
            data: { ...session, ipAddress: null, userAgent: null },
          }),
        },
      },
    },
    rateLimit: { enabled: false }, // атомарный PostgreSQL limiter в нашем единственном API
    logger: { disabled: true },
    telemetry: { enabled: false },
  });
}
export function auth() {
  return (instance ??= createAuth());
}
