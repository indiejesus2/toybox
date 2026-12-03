import "server-only";

const DEV_APP_URL = "http://localhost:3000";

/** `next build` runs with NODE_ENV=production but has no deploy settings, so it is not "production". */
function isProduction(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build";
}

/**
 * Reads a setting that a deployed app cannot run without. Only checks when called (never at import),
 * and never during `next build`.
 */
export function requiredInProduction(name: string): string | undefined {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (isProduction()) throw new Error(`Missing required setting: ${name}`);
  return undefined;
}

/** The site's base URL without a trailing slash. */
export function appUrlBase(): string {
  return (requiredInProduction("BETTER_AUTH_URL") ?? DEV_APP_URL).replace(/\/+$/, "");
}

/** Absolute URL for a path, based on BETTER_AUTH_URL. */
export function appUrl(path: string): string {
  return `${appUrlBase()}${path}`;
}

/** Real email only when a Resend key is set; otherwise messages are logged (development). */
export const emailMode = (): "resend" | "console" => (process.env.RESEND_API_KEY?.trim() ? "resend" : "console");

/** Settings a deployed app cannot run without. */
export const PRODUCTION_SETTINGS = [
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "BLOB_READ_WRITE_TOKEN",
] as const;

/** Throws `Missing required setting: NAME` for the first missing one. A no-op outside production and during `next build`. */
export function checkProductionSettings(): void {
  for (const name of PRODUCTION_SETTINGS) requiredInProduction(name);
}
