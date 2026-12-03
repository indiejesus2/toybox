import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { cleanProfile } from "@/domain/profile";
import { ValidationError } from "@/domain/validation";
import { prisma } from "@/server/db";
import { appUrlBase, requiredInProduction } from "@/server/config";
import { sendEmail } from "@/server/email";

/** Runs the shared profile rules, reporting a rule failure to Better Auth as a bad request. */
function cleanProfileForAuth<T extends { name?: unknown; phone?: unknown }>(data: T): T {
  try {
    return cleanProfile(data);
  } catch (e) {
    if (e instanceof ValidationError) throw new APIError("BAD_REQUEST", { message: e.message });
    throw e;
  }
}

export const auth = betterAuth({
  baseURL: appUrlBase(),
  secret: requiredInProduction("BETTER_AUTH_SECRET"),
  trustedOrigins: [appUrlBase()],
  database: prismaAdapter(prisma, { provider: "postgresql" }),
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
