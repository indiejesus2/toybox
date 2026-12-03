import "server-only";
import { loadService } from "@/server/db";

/**
 * Settings the deployed app reads from its service input (see service.mjs).
 * Every reader runs at request time, never at import.
 */

/** The secret that signs Better Auth sessions. */
export function authSecret(): string {
  return loadService().input.authSecret.expose();
}

/** The site's base URL without a trailing slash. */
export function appUrlBase(): string {
  return loadService().input.authBaseUrl.replace(/\/+$/, "");
}

/** Absolute URL for a path, based on the app's base URL. */
export function appUrl(path: string): string {
  return `${appUrlBase()}${path}`;
}

/** The From address for outgoing email. */
export function emailFrom(): string {
  return loadService().input.emailFrom;
}

/** Real email only when a Resend key is set; otherwise messages are logged (development). */
export function emailMode(): "resend" | "console" {
  return loadService().input.resendApiKey.expose().trim() ? "resend" : "console";
}

/** The Resend API key. */
export function resendApiKey(): string {
  return loadService().input.resendApiKey.expose();
}

/** The token that stores uploaded photos in blob storage. */
export function blobToken(): string {
  return loadService().input.blobToken.expose();
}

/** Settings a deployed app cannot run without. */
export const PRODUCTION_SETTINGS = [
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "BLOB_READ_WRITE_TOKEN",
] as const;

/** `next build` runs with NODE_ENV=production but has no deploy settings, so it is not "production". */
function isProduction(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build";
}

/** Throws `Missing required setting: NAME` for the first missing one. A no-op outside production. */
export function checkProductionSettings(): void {
  if (!isProduction()) return;
  const input = loadService().input;
  const values = [input.authSecret.expose(), input.authBaseUrl, input.resendApiKey.expose(), input.emailFrom, input.blobToken.expose()];
  for (const [i, name] of PRODUCTION_SETTINGS.entries()) {
    if (!values[i]?.trim()) throw new Error(`Missing required setting: ${name}`);
  }
}
