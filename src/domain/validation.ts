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

export function cleanOptionalText(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be between 0 and ${max} characters`);
  }
  const text = value.trim();
  if (text === "") return null;
  return cleanText(text, field, { min: 1, max });
}

export function cleanUrl(value: unknown): { url: string; urlKey: string } | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new ValidationError("Links must start with http:// or https://");
  const url = value.trim();
  if (url === "") return null;
  if (url.length > 2000) throw new ValidationError("Links must be 2000 characters or fewer");
  const urlKey = normalizeProductUrl(url);
  if (urlKey === null) throw new ValidationError("Links must start with http:// or https://");
  return { url, urlKey };
}
