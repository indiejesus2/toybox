import "server-only";
import { randomUUID } from "node:crypto";
import { and } from "@prisma/orm-postgres/orm-client";
import { canEditItem, canManageChildren, canViewChild } from "@/domain/permissions";
import { db } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { getActor } from "@/server/families";
import { processPhoto } from "@/server/photo-processing";
import { deletePhoto, readPhoto, storePhoto } from "@/server/photo-storage";

/** Removing a stored file must never fail the request that made it unreachable: log and move on. */
async function deleteStoredFile(pathname: string): Promise<void> {
  try {
    await deletePhoto(pathname);
  } catch (err) {
    console.error(`Could not delete stored photo ${pathname}`, err);
  }
}

/** Deletes a photo's row and its stored file (the file delete failing is logged, not thrown). */
export async function discardPhoto(photoId: string): Promise<void> {
  const photo = await db()
    .orm.public.Photo.select("pathname")
    .first({ id: photoId });
  if (!photo) return;
  await db()
    .orm.public.Photo.where({ id: photoId })
    .deleteAll();
  await deleteStoredFile(photo.pathname);
}

type Owner = { kind: "child" | "item"; id: string };

/**
 * Stores the new file first, swaps the DB rows in one transaction, then deletes the old file.
 * If the DB step fails the new file is removed again.
 */
async function replacePhoto(owner: Owner, familyId: string, childId: string, file: Buffer): Promise<{ photoId: string }> {
  const processed = await processPhoto(file);
  const photoId = randomUUID();
  const pathname = `photos/${familyId}/${photoId}.webp`;
  await storePhoto(pathname, processed.data);
  let oldPathname: string | null;
  try {
    oldPathname = await db().transaction(async (tx) => {
      const current =
        owner.kind === "child"
          ? await tx.orm.public.Child.include("photo", (p) => p.select("id", "pathname")).first({ id: owner.id })
          : await tx.orm.public.Item.include("photo", (p) => p.select("id", "pathname")).first({ id: owner.id });
      if (!current) throw new NotFoundError();
      await tx.orm.public.Photo.create({
        id: photoId,
        familyId,
        childId,
        pathname,
        width: processed.width,
        height: processed.height,
      });
      // Conditional on the photo we read, so a concurrent set cannot leave an orphaned row and file.
      let count: number;
      if (owner.kind === "child") {
        count = await tx.orm.public.Child
          .where((c) =>
            and(c.id.eq(owner.id), current.photo ? c.photoId.eq(current.photo.id) : c.photoId.isNull()),
          )
          .updateAndCount({ photoId });
      } else {
        count = await tx.orm.public.Item
          .where((i) =>
            and(i.id.eq(owner.id), current.photo ? i.photoId.eq(current.photo.id) : i.photoId.isNull()),
          )
          .updateAndCount({ photoId });
      }
      if (count === 0) throw new ConflictError("This photo was just changed by someone else. Try again.");
      if (current.photo) await tx.orm.public.Photo.where({ id: current.photo.id }).delete();
      return current.photo?.pathname ?? null;
    });
  } catch (err) {
    await deleteStoredFile(pathname);
    throw err;
  }
  if (oldPathname) await deleteStoredFile(oldPathname);
  return { photoId };
}

async function clearPhoto(owner: Owner): Promise<void> {
  const oldPathname = await db().transaction(async (tx) => {
    const current =
      owner.kind === "child"
        ? await tx.orm.public.Child.include("photo", (p) => p.select("id", "pathname")).first({ id: owner.id })
        : await tx.orm.public.Item.include("photo", (p) => p.select("id", "pathname")).first({ id: owner.id });
    if (!current?.photo) return null;
    // The owner's photoId becomes null via the FK. Conditional, so a concurrent change is a conflict, not a 500.
    const count = await tx.orm.public.Photo.where({ id: current.photo.id }).deleteAndCount();
    if (count === 0) throw new ConflictError("This photo was just changed by someone else. Try again.");
    return current.photo.pathname;
  });
  if (oldPathname) await deleteStoredFile(oldPathname);
}

async function authorizeChild(userId: string, familyId: string, childId: string): Promise<void> {
  const actor = await getActor(userId, familyId);
  const child = await db()
    .orm.public.Child.select("id", "familyId")
    .first({ id: childId });
  if (!child || child.familyId !== familyId || !canViewChild(actor, child.id)) throw new NotFoundError();
  if (!canManageChildren(actor)) throw new ForbiddenError();
}

async function authorizeItem(userId: string, familyId: string, itemId: string): Promise<{ childId: string }> {
  const actor = await getActor(userId, familyId);
  const item = await db()
    .orm.public.Item.include("child", (c) => c.select("familyId"))
    .first({ id: itemId });
  if (!item || item.child?.familyId !== familyId || !canViewChild(actor, item.childId)) throw new NotFoundError();
  if (!canEditItem(actor, item)) throw new ForbiddenError();
  return { childId: item.childId };
}

/** Guardians only. */
export async function setChildPhoto(userId: string, familyId: string, childId: string, file: Buffer): Promise<{ photoId: string }> {
  await authorizeChild(userId, familyId, childId);
  return replacePhoto({ kind: "child", id: childId }, familyId, childId, file);
}

/** Anyone who can edit the item (its planner, or a guardian). */
export async function setItemPhoto(userId: string, familyId: string, itemId: string, file: Buffer): Promise<{ photoId: string }> {
  const { childId } = await authorizeItem(userId, familyId, itemId);
  return replacePhoto({ kind: "item", id: itemId }, familyId, childId, file);
}

export async function removeChildPhoto(userId: string, familyId: string, childId: string): Promise<void> {
  await authorizeChild(userId, familyId, childId);
  await clearPhoto({ kind: "child", id: childId });
}

export async function removeItemPhoto(userId: string, familyId: string, itemId: string): Promise<void> {
  await authorizeItem(userId, familyId, itemId);
  await clearPhoto({ kind: "item", id: itemId });
}

/**
 * Checks that the user may see a photo: a member of the photo's family who can see its child.
 * NotFoundError otherwise: the same answer for "no such photo" and "not yours".
 */
export async function authorizePhoto(userId: string, photoId: string): Promise<{ pathname: string }> {
  const photo = await db()
    .orm.public.Photo.select("familyId", "childId", "pathname")
    .first({ id: photoId });
  if (!photo) throw new NotFoundError();
  const actor = await getActor(userId, photo.familyId);
  if (!canViewChild(actor, photo.childId)) throw new NotFoundError();
  return { pathname: photo.pathname };
}

/** Reads an authorized photo's stored file; NotFoundError if the file is gone. */
export async function readAuthorizedPhoto(photo: { pathname: string }): Promise<ReadableStream<Uint8Array>> {
  const stream = await readPhoto(photo.pathname);
  if (!stream) throw new NotFoundError();
  return stream;
}

/** The only way a photo's bytes leave the server: authorizePhoto, then the stored file. */
export async function openPhoto(userId: string, photoId: string): Promise<ReadableStream<Uint8Array>> {
  return readAuthorizedPhoto(await authorizePhoto(userId, photoId));
}
