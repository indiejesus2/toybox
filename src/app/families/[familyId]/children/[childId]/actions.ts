"use server";

import { revalidatePath } from "next/cache";
import { optionalPhoto } from "@/domain/photos";
import { runAction, STALE_ITEM_MESSAGE, type ActionResult } from "@/server/action-errors";
import { addItem, confirmGiven, deleteItem, markGiven, rejectGiven, updateItem } from "@/server/items";
import { removeItemPhoto, setItemPhoto } from "@/server/photos";
import { requireUser } from "@/server/session";

type Prev = ActionResult<unknown> | null;

function itemFields(formData: FormData) {
  return {
    name: formData.get("name"),
    url: formData.get("url"),
    category: formData.get("category"),
    note: formData.get("note"),
  };
}

// Actions on an existing item answer "not found" inline: a late tap on a removed item shouldn't
// replace the whole page. Same message whether it was deleted, hidden, or never in this family.
const staleItem = { notFoundMessage: STALE_ITEM_MESSAGE };

/** The chosen photo as bytes, or null when none was chosen. */
async function photoBytes(formData: FormData): Promise<Buffer | null> {
  const file = optionalPhoto(formData.get("photo"));
  return file ? Buffer.from(await file.arrayBuffer()) : null;
}

function revalidateChild(familyId: string, childId: string) {
  revalidatePath(`/families/${familyId}`);
  revalidatePath(`/families/${familyId}/children/${childId}`);
}

export async function addItemAction(
  familyId: string,
  childId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult<{ id: string; photoError?: string }>> {
  const user = await requireUser();
  const status = formData.get("status") === "HAS" ? "HAS" : "PLANNED";
  const confirmDuplicate = formData.get("confirmDuplicate") === "true";
  const photo = await runAction(() => photoBytes(formData));
  if (!photo.ok) return photo;
  const result = await runAction(() =>
    addItem(user.id, familyId, childId, { ...itemFields(formData), status }, { confirmDuplicate }),
  );
  if (!result.ok) return result;
  // A duplicate warning comes back before anything is saved; "Save anyway" resubmits the photo too.
  if (!result.data.ok) return { ok: false, duplicates: result.data.duplicates };
  const id = result.data.id;
  revalidateChild(familyId, childId);
  if (!photo.data) return { ok: true, data: { id } };
  // The item is saved either way, so a photo problem is reported alongside success: failing the
  // whole action would keep the form filled in and invite adding the item twice.
  const bytes = photo.data;
  const saved = await runAction(() => setItemPhoto(user.id, familyId, id, bytes), staleItem);
  if (saved.ok || !("error" in saved)) return { ok: true, data: { id } };
  return { ok: true, data: { id, photoError: saved.error } };
}

export async function updateItemAction(
  familyId: string,
  childId: string,
  itemId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  let fieldsSaved = false;
  const result = await runAction(async () => {
    const photo = await photoBytes(formData);
    await updateItem(user.id, familyId, itemId, itemFields(formData));
    fieldsSaved = true;
    // If the photo fails the form stays open with the error; saving again just rewrites the fields.
    if (photo) await setItemPhoto(user.id, familyId, itemId, photo);
  }, staleItem);
  if (fieldsSaved) revalidateChild(familyId, childId);
  return result;
}

export async function removeItemPhotoAction(familyId: string, childId: string, itemId: string): Promise<ActionResult> {
  return itemStep(familyId, childId, (userId) => removeItemPhoto(userId, familyId, itemId));
}

/** Shared shape for the one-button item actions (delete, mark given, confirm, reject). */
async function itemStep(
  familyId: string,
  childId: string,
  step: (userId: string) => Promise<void>,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => step(user.id), staleItem);
  if (result.ok) revalidateChild(familyId, childId);
  return result;
}

export async function deleteItemAction(familyId: string, childId: string, itemId: string): Promise<ActionResult> {
  return itemStep(familyId, childId, (userId) => deleteItem(userId, familyId, itemId));
}

export async function markGivenAction(familyId: string, childId: string, itemId: string): Promise<ActionResult> {
  return itemStep(familyId, childId, (userId) => markGiven(userId, familyId, itemId));
}

export async function confirmGivenAction(familyId: string, childId: string, itemId: string): Promise<ActionResult> {
  return itemStep(familyId, childId, (userId) => confirmGiven(userId, familyId, itemId));
}

export async function rejectGivenAction(familyId: string, childId: string, itemId: string): Promise<ActionResult> {
  return itemStep(familyId, childId, (userId) => rejectGiven(userId, familyId, itemId));
}
