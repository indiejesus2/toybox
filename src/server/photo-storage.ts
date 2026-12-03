import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { del, get, put } from "@vercel/blob";
import { requiredInProduction } from "@/server/config";

const PATHNAME = /^photos\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.webp$/;

/** Blob when a token is set; local disk only outside production (production without a token throws). */
export function photoStorageMode(): "blob" | "local" {
  return requiredInProduction("BLOB_READ_WRITE_TOKEN") ? "blob" : "local";
}

/**
 * Local disk is for development only. `turbopackIgnore` stops the build from treating this runtime
 * path as a file the server needs, which would otherwise trace the whole project into the deployment.
 */
function localPath(pathname: string): string {
  return path.join(/* turbopackIgnore: true */ process.env.PHOTO_DIR?.trim() || ".data/photos", pathname);
}

function checked(pathname: string): string {
  if (!PATHNAME.test(pathname)) throw new Error(`Invalid photo pathname: ${pathname}`);
  return pathname;
}

export async function storePhoto(pathname: string, data: Buffer): Promise<void> {
  checked(pathname);
  if (photoStorageMode() === "blob") {
    await put(pathname, data, { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
    return;
  }
  const file = localPath(pathname);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}

export async function readPhoto(pathname: string): Promise<ReadableStream<Uint8Array> | null> {
  checked(pathname);
  if (photoStorageMode() === "blob") {
    const result = await get(pathname, { access: "private" });
    return result?.stream ?? null;
  }
  const file = localPath(pathname);
  try {
    await stat(file);
  } catch {
    return null;
  }
  return Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
}

export async function deletePhoto(pathname: string): Promise<void> {
  checked(pathname);
  if (photoStorageMode() === "blob") {
    await del(pathname);
    return;
  }
  await rm(localPath(pathname), { force: true });
}
