import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { setChildPhoto } from "@/server/photos";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.user }));

const dirs: string[] = [];

beforeEach(async () => {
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

const call = (photoId: string) => GET(new Request("http://localhost/api/photos/x"), { params: Promise.resolve({ photoId }) });

describe("GET /api/photos/[photoId]", () => {
  it("serves a visible photo with private caching headers; 404 with no body otherwise", async () => {
    const mom = await createTestUser("Mom");
    const stranger = await createTestUser("Stranger");
    const { familyId, childIds } = await createTestFamily({ guardian: mom, childNames: ["Maya"] });
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).png().toBuffer();
    const { photoId } = await setChildPhoto(mom.id, familyId, childIds.Maya, png);

    const anonymous = await call(photoId);
    expect(anonymous.status).toBe(404);
    expect(await anonymous.text()).toBe("");

    session.user = stranger;
    const hidden = await call(photoId);
    expect(hidden.status).toBe(404);
    expect(await hidden.text()).toBe("");

    session.user = mom;
    const ok = await call(photoId);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/webp");
    expect(ok.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(ok.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).format).toBe("webp");

    expect((await call("nope")).status).toBe(404);
  });
});
