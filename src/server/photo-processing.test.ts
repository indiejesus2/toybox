import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_PHOTO_BYTES } from "@/domain/photos";
import { processPhoto } from "@/server/photo-processing";

const MESSAGE = "Photos must be JPEG, PNG, WebP or HEIC, up to 10 MB.";

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });

describe("processPhoto", () => {
  it("strips EXIF/GPS and applies orientation", async () => {
    const input = await solid(3000, 2000)
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: {
          IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 44/1 55/1", GPSLongitudeRef: "W", GPSLongitude: "73/1 59/1 9/1" },
        },
      })
      .toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const out = await processPhoto(input);
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect([meta.width, meta.height]).toEqual([1067, 1600]);
    expect([out.width, out.height]).toEqual([1067, 1600]);
  });

  it("does not upscale small images", async () => {
    const out = await processPhoto(await solid(400, 300).png().toBuffer());
    expect([out.width, out.height]).toEqual([400, 300]);
  });

  it("accepts a GIF", async () => {
    const out = await processPhoto(await solid(50, 40).gif().toBuffer());
    expect(out.width).toBe(50);
  });

  it("rejects non-images", async () => {
    await expect(processPhoto(Buffer.from("hello, not an image"))).rejects.toThrow(MESSAGE);
    await expect(processPhoto(Buffer.from("photo.jpg"))).rejects.toMatchObject({ name: "ValidationError", message: MESSAGE });
    await expect(processPhoto(Buffer.alloc(0))).rejects.toThrow(MESSAGE);
  });

  it("rejects oversized input without decoding", async () => {
    await expect(processPhoto(Buffer.alloc(MAX_PHOTO_BYTES + 1))).rejects.toThrow(MESSAGE);
  });

  it("rejects images with too many pixels", async () => {
    const huge = await solid(8000, 8000).png({ compressionLevel: 9 }).toBuffer();
    await expect(processPhoto(huge)).rejects.toThrow(MESSAGE);
  });
});
