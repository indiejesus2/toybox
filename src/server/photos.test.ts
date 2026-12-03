import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getFamilyView } from "@/server/families";
import { addItem, deleteItem, getChildView } from "@/server/items";
import { authorizePhoto, openPhoto, removeChildPhoto, removeItemPhoto, setChildPhoto, setItemPhoto } from "@/server/photos";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

type Tx = typeof prisma;
const dirs: string[] = [];
let dir: string;

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDb();
  dir = await mkdtemp(path.join(tmpdir(), "toybox-photos-svc-"));
  dirs.push(dir);
  vi.stubEnv("PHOTO_DIR", dir);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

async function image(color = "#ff0000") {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: color } }).png().toBuffer();
}

async function setup() {
  const mom = await createTestUser("Mom");
  const ben = await createTestUser("Uncle Ben");
  const friend = await createTestUser("Friend");
  const outsider = await createTestUser("Outsider");
  const { familyId, childIds } = await createTestFamily({
    guardian: mom,
    childNames: ["Maya", "Leo"],
    members: [
      { user: ben, role: "MEMBER", childAccess: "ALL" },
      { user: friend, role: "MEMBER", childAccess: "SELECTED", visibleChildNames: ["Maya"] },
    ],
  });
  return { mom, ben, friend, outsider, familyId, maya: childIds.Maya, leo: childIds.Leo };
}

async function plan(userId: string, familyId: string, childId: string, name: string) {
  const r = await addItem(userId, familyId, childId, { name, status: "PLANNED" }, { confirmDuplicate: false });
  if (!r.ok) throw new Error("unexpected duplicate");
  return r.id;
}

const fileFor = (familyId: string, photoId: string) => path.join(dir, "photos", familyId, `${photoId}.webp`);

async function bytes(stream: ReadableStream<Uint8Array>) {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

describe("photos", () => {
  it("guardian sets a child photo; member cannot", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    expect(existsSync(fileFor(s.familyId, photoId))).toBe(true);
    const row = await prisma.photo.findUniqueOrThrow({ where: { id: photoId } });
    expect(row).toMatchObject({ familyId: s.familyId, childId: s.maya, pathname: `photos/${s.familyId}/${photoId}.webp` });
    expect((await sharp(await bytes(await openPhoto(s.ben.id, photoId))).metadata()).format).toBe("webp");

    await expect(setChildPhoto(s.ben.id, s.familyId, s.maya, await image())).rejects.toThrow(ForbiddenError);
    await expect(removeChildPhoto(s.ben.id, s.familyId, s.maya)).rejects.toThrow(ForbiddenError);
  });

  it("rejects non-images without storing anything", async () => {
    const s = await setup();
    await expect(setChildPhoto(s.mom.id, s.familyId, s.maya, Buffer.from("nope"))).rejects.toThrow(ValidationError);
    expect(await prisma.photo.count()).toBe(0);
  });

  it("planner sets their gift's photo; another member cannot", async () => {
    const s = await setup();
    const itemId = await plan(s.ben.id, s.familyId, s.maya, "Train");
    const { photoId } = await setItemPhoto(s.ben.id, s.familyId, itemId, await image());
    expect((await prisma.photo.findUniqueOrThrow({ where: { id: photoId } })).childId).toBe(s.maya);
    await expect(setItemPhoto(s.friend.id, s.familyId, itemId, await image())).rejects.toThrow(ForbiddenError);
    await expect(removeItemPhoto(s.friend.id, s.familyId, itemId)).rejects.toThrow(ForbiddenError);
    await removeItemPhoto(s.ben.id, s.familyId, itemId);
    expect(await prisma.photo.count()).toBe(0);
    expect(existsSync(fileFor(s.familyId, photoId))).toBe(false);
  });

  it("openPhoto: hidden child, non-member, removed member, unknown id -> NotFoundError", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.leo, await image());
    await expect(openPhoto(s.friend.id, photoId)).rejects.toThrow(NotFoundError);
    await expect(openPhoto(s.outsider.id, photoId)).rejects.toThrow(NotFoundError);
    await expect(openPhoto(s.ben.id, "missing")).rejects.toThrow(NotFoundError);
    await expect(openPhoto(s.ben.id, photoId)).resolves.toBeDefined();

    await prisma.membership.deleteMany({ where: { userId: s.ben.id } });
    await expect(openPhoto(s.ben.id, photoId)).rejects.toThrow(NotFoundError);
  });

  it("openPhoto: missing file -> NotFoundError", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    await rm(fileFor(s.familyId, photoId));
    await expect(openPhoto(s.mom.id, photoId)).rejects.toThrow(NotFoundError);
  });

  it("authorizePhoto checks access without touching the stored file", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.leo, await image());
    await rm(fileFor(s.familyId, photoId));
    await expect(authorizePhoto(s.ben.id, photoId)).resolves.toEqual({ pathname: `photos/${s.familyId}/${photoId}.webp` });
    await expect(authorizePhoto(s.friend.id, photoId)).rejects.toThrow(NotFoundError);
    await expect(authorizePhoto(s.outsider.id, photoId)).rejects.toThrow(NotFoundError);
    await expect(authorizePhoto(s.ben.id, "missing")).rejects.toThrow(NotFoundError);
  });

  it("replacing deletes the old row and stored file", async () => {
    const s = await setup();
    const first = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    const second = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image("#00ff00"));
    expect(second.photoId).not.toBe(first.photoId);
    expect(existsSync(fileFor(s.familyId, first.photoId))).toBe(false);
    expect(existsSync(fileFor(s.familyId, second.photoId))).toBe(true);
    expect(await prisma.photo.count()).toBe(1);
    expect((await prisma.child.findUniqueOrThrow({ where: { id: s.maya } })).photoId).toBe(second.photoId);
  });

  it("removing a child photo clears the link and the file", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    await removeChildPhoto(s.mom.id, s.familyId, s.maya);
    expect(existsSync(fileFor(s.familyId, photoId))).toBe(false);
    expect((await prisma.child.findUniqueOrThrow({ where: { id: s.maya } })).photoId).toBeNull();
  });

  it("deleteItem deletes its photo", async () => {
    const s = await setup();
    const itemId = await plan(s.ben.id, s.familyId, s.maya, "Train");
    const { photoId } = await setItemPhoto(s.ben.id, s.familyId, itemId, await image());
    await deleteItem(s.ben.id, s.familyId, itemId);
    expect(await prisma.photo.count()).toBe(0);
    expect(existsSync(fileFor(s.familyId, photoId))).toBe(false);
  });

  it("ItemView and ChildSummary expose photoId", async () => {
    const s = await setup();
    const itemId = await plan(s.ben.id, s.familyId, s.maya, "Train");
    const child = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    const item = await setItemPhoto(s.ben.id, s.familyId, itemId, await image());
    const view = await getFamilyView(s.mom.id, s.familyId);
    expect(view.children.find((c) => c.id === s.maya)?.photoId).toBe(child.photoId);
    expect(view.children.find((c) => c.id === s.leo)?.photoId).toBeNull();
    const items = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(items.planned[0].photoId).toBe(item.photoId);
  });

  it("a concurrent first-time set leaves no orphan: the loser gets ConflictError", async () => {
    const s = await setup();
    const real = prisma.$transaction.bind(prisma) as unknown as (fn: (tx: Tx) => Promise<unknown>) => Promise<unknown>;
    // Right after the transaction reads "no photo yet", a rival request sets one (inside the same tx, so it is deterministic).
    vi.spyOn(prisma, "$transaction").mockImplementationOnce(((fn: (tx: Tx) => Promise<unknown>) =>
      real((tx) => {
        const child = new Proxy(tx.child, {
          get: (target, prop) =>
            prop === "findUnique"
              ? async (args: Parameters<Tx["child"]["findUnique"]>[0]) => {
                  const result = await target.findUnique(args);
                  const rival = await tx.photo.create({
                    data: { id: "rival", familyId: s.familyId, childId: s.maya, pathname: `photos/${s.familyId}/rival.webp`, width: 1, height: 1 },
                  });
                  await target.update({ where: { id: s.maya }, data: { photoId: rival.id } });
                  return result;
                }
              : Reflect.get(target, prop),
        });
        return fn(new Proxy(tx, { get: (t, prop) => (prop === "child" ? child : Reflect.get(t, prop)) }));
      })) as never);
    await expect(setChildPhoto(s.mom.id, s.familyId, s.maya, await image())).rejects.toThrow(ConflictError);
    expect(await readdir(path.join(dir, "photos", s.familyId))).toEqual([]);
  });

  it("removing a photo that someone else just replaced gets ConflictError, not a server error", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.maya, await image());
    const real = prisma.$transaction.bind(prisma) as unknown as (fn: (tx: Tx) => Promise<unknown>) => Promise<unknown>;
    // Right after the transaction reads the current photo, a rival request replaces it (inside the same tx, so it is deterministic).
    vi.spyOn(prisma, "$transaction").mockImplementationOnce(((fn: (tx: Tx) => Promise<unknown>) =>
      real((tx) => {
        const child = new Proxy(tx.child, {
          get: (target, prop) =>
            prop === "findUnique"
              ? async (args: Parameters<Tx["child"]["findUnique"]>[0]) => {
                  const result = await target.findUnique(args);
                  const rival = await tx.photo.create({
                    data: { id: "rival", familyId: s.familyId, childId: s.maya, pathname: `photos/${s.familyId}/rival.webp`, width: 1, height: 1 },
                  });
                  await target.update({ where: { id: s.maya }, data: { photoId: rival.id } });
                  await tx.photo.delete({ where: { id: photoId } });
                  return result;
                }
              : Reflect.get(target, prop),
        });
        return fn(new Proxy(tx, { get: (t, prop) => (prop === "child" ? child : Reflect.get(t, prop)) }));
      })) as never);
    await expect(removeChildPhoto(s.mom.id, s.familyId, s.maya)).rejects.toThrow(ConflictError);
    // Nothing was deleted: the rolled-back state still has the original photo and its file.
    expect((await prisma.child.findUniqueOrThrow({ where: { id: s.maya } })).photoId).toBe(photoId);
    expect(existsSync(fileFor(s.familyId, photoId))).toBe(true);
  });

  it("a failing database step removes the newly stored file", async () => {
    const s = await setup();
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db down"));
    await expect(setChildPhoto(s.mom.id, s.familyId, s.maya, await image())).rejects.toThrow("db down");
    expect(await readdir(path.join(dir, "photos", s.familyId))).toEqual([]);
    expect(await prisma.photo.count()).toBe(0);
  });

  it("a member narrowed away from the child can no longer open its photo", async () => {
    const s = await setup();
    const { photoId } = await setChildPhoto(s.mom.id, s.familyId, s.leo, await image());
    const membership = await prisma.membership.findFirstOrThrow({ where: { userId: s.ben.id } });
    await prisma.membership.update({
      where: { id: membership.id },
      data: { childAccess: "SELECTED", visibleChildren: { create: [{ childId: s.maya }] } },
    });
    await expect(openPhoto(s.ben.id, photoId)).rejects.toThrow(NotFoundError);
  });

  it("another family's child or item id with your own familyId -> NotFoundError", async () => {
    const s = await setup();
    const other = await createTestUser("Other");
    const o = await createTestFamily({ guardian: other, childNames: ["Zed"] });
    const theirItem = await plan(other.id, o.familyId, o.childIds.Zed, "Ball");
    await expect(setChildPhoto(s.mom.id, s.familyId, o.childIds.Zed, await image())).rejects.toThrow(NotFoundError);
    await expect(setItemPhoto(s.mom.id, s.familyId, theirItem, await image())).rejects.toThrow(NotFoundError);
    expect(await prisma.photo.count()).toBe(0);
  });
});
