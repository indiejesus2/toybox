import { ValidationError } from "@/domain/validation";

/** Photo rules shared by the browser (pre-shrink, size check) and the server (processing). */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 1600;
export const PHOTO_MESSAGE = "Photos must be JPEG, PNG, WebP or HEIC, up to 10 MB.";

/** The size that fits inside a `maxSide` square, keeping the shape and never enlarging. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A photo from a form, or null when none was chosen (an empty file input sends an empty file). */
export function optionalPhoto(value: FormDataEntryValue | null): File | null {
  if (value === null) return null;
  if (!(value instanceof File)) throw new ValidationError(PHOTO_MESSAGE);
  return value.size === 0 ? null : value;
}

export function requiredPhoto(value: FormDataEntryValue | null): File {
  const file = optionalPhoto(value);
  if (!file) throw new ValidationError(PHOTO_MESSAGE);
  return file;
}
