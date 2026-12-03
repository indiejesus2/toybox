import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { setChildPhoto } from "@/server/photos";
import * as storage from "@/server/photo-storage";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.user }));

const dirs: string[] = [];

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDb();
  const dir = await mkdtemp(path.join(tmpdir(), "toybox-photos-route-"));
  dirs.push(dir);
  vi.stubEnv("PHOTO_DIR", dir);
  session.user = null;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

const call = (photoId: string, ifNoneMatch?: string) =>
  GET(new Request("http://localhost/api/photos/x", { headers: ifNoneMatch ? { "If-None-Match": ifNoneMatch } : {} }), {
    params: Promise.resolve({ photoId }),
  });

async function setup() {
  const mom = await createTestUser("Mom");
  const stranger = await createTestUser("Stranger");
  const { familyId, childIds } = await createTestFamily({ guardian: mom, childNames: ["Maya"] });
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).png().toBuffer();
  const { photoId } = await setChildPhoto(mom.id, familyId, childIds.Maya, png);
  return { mom, stranger, photoId };
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(res.headers.get("ETag")).toBeNull();
  expect(await res.text()).toBe("");
}

describe("GET /api/photos/[photoId]", () => {
  it("serves a visible photo that must be revalidated every view; 404 with no body otherwise", async () => {
    const { mom, stranger, photoId } = await setup();

    await expectNotFound(await call(photoId));

    session.user = stranger;
    await expectNotFound(await call(photoId));

    session.user = mom;
    const ok = await call(photoId);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/webp");
    expect(ok.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(ok.headers.get("ETag")).toBe(`"${photoId}"`);
    expect(ok.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).format).toBe("webp");

    await expectNotFound(await call("nope"));
  });

  it("a matching If-None-Match gets 304 for the owner without reading the stored file", async () => {
    const { mom, photoId } = await setup();
    session.user = mom;
    const read = vi.spyOn(storage, "readPhoto");
    const res = await call(photoId, `"${photoId}"`);
    expect(res.status).toBe(304);
    expect(res.headers.get("ETag")).toBe(`"${photoId}"`);
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(await res.text()).toBe("");
    expect(read).not.toHaveBeenCalled();

    const weakOrListed = await call(photoId, `"other", W/"${photoId}"`);
    expect(weakOrListed.status).toBe(304);
    expect(read).not.toHaveBeenCalled();
    expect((await call(photoId, `"other"`)).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(1); // the spy does see reads, so "not called" above means something
  });

  it("a stranger or anonymous viewer with the cached ETag gets 404, never 304", async () => {
    const { stranger, photoId } = await setup();
    const etag = `"${photoId}"`;
    await expectNotFound(await call(photoId, etag));
    await expectNotFound(await call(photoId, "*"));
    session.user = stranger;
    await expectNotFound(await call(photoId, etag));
    await expectNotFound(await call(photoId, "*"));
  });
});
