import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { cleanOptionalText, cleanText, ValidationError } from "@/domain/validation";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";

/** Trims and length-checks the profile fields people type (name 1–100, phone 0–30). */
function cleanProfile<T extends { name?: unknown; phone?: unknown }>(data: T): T {
  try {
    return {
      ...data,
      ...("name" in data ? { name: cleanText(data.name, "Name", { min: 1, max: 100 }) } : {}),
      ...("phone" in data ? { phone: cleanOptionalText(data.phone, "Phone", 30) } : {}),
    };
  } catch (e) {
    if (e instanceof ValidationError) throw new APIError("BAD_REQUEST", { message: e.message });
    throw e;
  }
}

export const auth = betterAuth({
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
      create: { before: async (user) => ({ data: cleanProfile(user) }) },
      update: { before: async (data) => ({ data: cleanProfile(data) }) },
    },
  },
  plugins: [nextCookies()],
});
