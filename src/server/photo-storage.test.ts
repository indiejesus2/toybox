import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deletePhoto, photoStorageMode, readPhoto, storePhoto } from "@/server/photo-storage";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "toybox-photos-"));
  vi.stubEnv("PHOTO_DIR", dir);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

async function bytes(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

describe("photo storage", () => {
  const pathname = "photos/fam_1/photo-1.webp";

  it("local round-trip and delete", async () => {
    const data = Buffer.from([1, 2, 3, 4, 5]);
    await storePhoto(pathname, data);
    const stream = await readPhoto(pathname);
    expect(stream).not.toBeNull();
    expect(await bytes(stream!)).toEqual(data);
    await deletePhoto(pathname);
    expect(await readPhoto(pathname)).toBeNull();
    await expect(deletePhoto(pathname)).resolves.toBeUndefined();
  });

  it("overwrites an existing photo", async () => {
    await storePhoto(pathname, Buffer.from("a"));
    await storePhoto(pathname, Buffer.from("b"));
    expect((await bytes((await readPhoto(pathname))!)).toString()).toBe("b");
  });

  it("rejects pathnames that could escape the folder", async () => {
    for (const bad of ["../x.webp", "photos/../../x.webp", "photos/a/b.png", "/etc/passwd", "photos/a/b/c.webp", "photos\a\b.webp"]) {
      await expect(storePhoto(bad, Buffer.from("x"))).rejects.toThrow("Invalid photo pathname");
      await expect(readPhoto(bad)).rejects.toThrow("Invalid photo pathname");
      await expect(deletePhoto(bad)).rejects.toThrow("Invalid photo pathname");
    }
  });

  it("uses blob mode when a token is set, local otherwise", () => {
    expect(photoStorageMode()).toBe("local");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "tok");
    expect(photoStorageMode()).toBe("blob");
  });

  it("production without a token throws instead of using local disk", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => photoStorageMode()).toThrow("Missing required setting: BLOB_READ_WRITE_TOKEN");
  });
});
