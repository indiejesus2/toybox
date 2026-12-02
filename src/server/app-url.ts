/** Absolute URL for a path, based on BETTER_AUTH_URL without a trailing slash. */
export function appUrl(path: string): string {
  const base = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path}`;
}
