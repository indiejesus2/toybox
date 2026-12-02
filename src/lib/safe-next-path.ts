const FALLBACK = "/families";

/** Returns a same-origin path (pathname + search) for post-sign-in navigation, or the fallback. */
export function safeNextPath(value: string | null, origin: string): string {
  if (!value || /[\u0000-\u001f\\]/.test(value)) return FALLBACK;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return FALLBACK;
    return url.pathname + url.search;
  } catch {
    return FALLBACK;
  }
}
