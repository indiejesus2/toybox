import "server-only";
import sharp from "sharp";
import { ValidationError } from "@/server/errors";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 1600;
const WEBP_QUALITY = 80;
/** Rejects decompression bombs: a tiny file that expands to a huge image. */
const MAX_INPUT_PIXELS = 50_000_000;
const MESSAGE = "Photos must be JPEG, PNG, WebP or HEIC, up to 10 MB.";

/**
 * Turns an uploaded photo into a private-safe WebP: orientation applied, longest side <= 1600px,
 * and no metadata (sharp drops EXIF/GPS unless asked to keep it). Anything undecodable is rejected.
 */
export async function processPhoto(input: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  if (input.length === 0 || input.length > MAX_PHOTO_BYTES) throw new ValidationError(MESSAGE);
  try {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, pages: 1 })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw new ValidationError(MESSAGE);
  }
}
