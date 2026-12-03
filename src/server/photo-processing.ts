import "server-only";
import sharp from "sharp";
import { MAX_PHOTO_BYTES, MAX_PHOTO_SIDE as MAX_SIDE, PHOTO_MESSAGE as MESSAGE } from "@/domain/photos";
import { ValidationError } from "@/server/errors";

const WEBP_QUALITY = 80;
/** Rejects decompression bombs: a tiny file that expands to a huge image. */
const MAX_INPUT_PIXELS = 50_000_000;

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
