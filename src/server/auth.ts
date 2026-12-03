import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { cleanProfile } from "@/domain/profile";
import { ValidationError } from "@/domain/validation";
import { loadService } from "@/server/db";
import { appUrlBase, authSecret } from "@/server/settings";
import { sendEmail } from "@/server/email";

let cachedAuth: ReturnType<typeof buildAuth> | undefined;
let cachedPool: Pool | undefined;

function authDatabase(): Kysely<Record<string, unknown>> {
  // The database arrives through the service declaration (service.mjs): its connection URL
  // is the binding's, never a DATABASE_URL environment variable.
  const { db } = loadService();
  cachedPool ??= new Pool({ connectionString: db.url, max: 10 });
  return new Kysely({ dialect: new PostgresDialect({ pool: cachedPool }) });
}

function buildAuth() {
  return betterAuth({
    baseURL: appUrlBase(),
    secret: authSecret(),
    trustedOrigins: [appUrlBase()],
    database: authDatabase(),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Reset your Toybox password",
          text: `Reset your password: ${url}`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Verify your Toybox email",
          text: `Verify your email: ${url}`,
        });
      },
    },
    user: {
      additionalFields: {
        phone: { type: "string", required: false, input: true },
      },
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: cleanProfileForAuth(user) }) },
        update: { before: async (data) => ({ data: cleanProfileForAuth(data) }) },
      },
    },
    plugins: [nextCookies()],
  });
}

/** Better Auth, configured from the service's input. Call it per request, never at module scope. */
function authInstance() {
  cachedAuth ??= buildAuth();
  return cachedAuth;
}

/**
 * Callable per request (`auth()`), and exposes the instance's surface directly
 * (`auth.api`), so both request code and direct callers work without building
 * Better Auth at module scope.
 */
export const auth = new Proxy(() => authInstance(), {
  get(_target, prop, receiver) {
    const instance = authInstance() as unknown as Record<string | symbol, unknown>;
    if (prop in instance) return instance[prop];
    return Reflect.get(_target as object, prop, receiver);
  },
}) as unknown as AuthInstance & (() => AuthInstance);

type AuthInstance = ReturnType<typeof buildAuth>;

/** Runs the shared profile rules, reporting a rule failure to Better Auth as a bad request. */
function cleanProfileForAuth<T extends { name?: unknown; phone?: unknown }>(data: T): T {
  try {
    return cleanProfile(data);
  } catch (e) {
    if (e instanceof ValidationError) throw new APIError("BAD_REQUEST", { message: e.message });
    throw e;
  }
}
