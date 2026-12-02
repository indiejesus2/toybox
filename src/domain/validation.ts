import { normalizeProductUrl } from "@/domain/duplicates";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export function cleanText(value: unknown, field: string, opts: { min: number; max: number }): string {
  const message = `${field} must be between ${opts.min} and ${opts.max} characters`;
  if (typeof value !== "string") throw new ValidationError(message);
  const text = value.trim();
  if (text.length < opts.min || text.length > opts.max) throw new ValidationError(message);
  return text;
}

// Control characters (including CR/LF) and Unicode line/paragraph separators.
const CONTROL_CHARACTERS = /[\p{Cc}\u2028\u2029]+/gu;

/**
 * Like cleanText, for names that end up in email subjects and headers: each run of control
 * characters becomes one space, so "Mom\r\nBcc: x" can't start a new header line.
 */
export function cleanName(value: unknown, field: string, opts: { min: number; max: number }): string {
  return cleanText(typeof value === "string" ? value.replace(CONTROL_CHARACTERS, " ") : value, field, opts);
}

export function cleanOptionalText(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be between 0 and ${max} characters`);
  }
  const text = value.trim();
  if (text === "") return null;
  return cleanText(text, field, { min: 1, max });
}

const WEB_URL_IN_TEXT = /https?:\/\/\S+/i;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"’”»]+$/;
const BARE_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)/i;

/**
 * Turns what people paste into a link candidate: share-sheet text ("Cool Toy https://a.co/d/x")
 * yields its first http(s) URL; a bare "target.com/p/x" gets https:// in front. Anything else is
 * returned as is, for the http(s) check to accept or reject.
 */
function linkFromPaste(text: string): string {
  if (/\s/.test(text)) {
    const found = WEB_URL_IN_TEXT.exec(text);
    return found ? found[0].replace(TRAILING_PUNCTUATION, "") : text;
  }
  return BARE_HOST.test(text) ? `https://${text}` : text;
}

export function cleanUrl(value: unknown): { url: string; urlKey: string } | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new ValidationError("Links must start with http:// or https://");
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const url = linkFromPaste(trimmed);
  if (url.length > 2000) throw new ValidationError("Links must be 2000 characters or fewer");
  const urlKey = normalizeProductUrl(url);
  if (urlKey === null) throw new ValidationError("Links must start with http:// or https://");
  return { url, urlKey };
}
