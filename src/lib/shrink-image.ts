import { fitWithin, MAX_PHOTO_SIDE } from "@/domain/photos";

const JPEG_QUALITY = 0.85;

/**
 * Shrinks a photo in the browser before upload: EXIF orientation applied, longest side at most
 * 1600px, JPEG at 0.85. If the browser can't decode it (for example HEIC outside Safari), the
 * original comes back unchanged and the server decides whether it can use it.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_PHOTO_SIDE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // JPEG has no transparency: put see-through PNG/GIF areas on white rather than black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    return blob ?? file;
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}
