"use server";

import { revalidatePath } from "next/cache";
import { runAction, STALE_ITEM_MESSAGE, type ActionResult } from "@/server/action-errors";
import { addItem, confirmGiven, deleteItem, markGiven, rejectGiven, updateItem } from "@/server/items";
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

function revalidateChild(familyId: string, childId: string) {
  revalidatePath(`/families/${familyId}`);
  revalidatePath(`/families/${familyId}/children/${childId}`);
}

export async function addItemAction(
  familyId: string,
  childId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const status = formData.get("status") === "HAS" ? "HAS" : "PLANNED";
  const confirmDuplicate = formData.get("confirmDuplicate") === "true";
  const result = await runAction(() =>
    addItem(user.id, familyId, childId, { ...itemFields(formData), status }, { confirmDuplicate }),
  );
  if (!result.ok) return result;
  if (!result.data.ok) return { ok: false, duplicates: result.data.duplicates };
  revalidateChild(familyId, childId);
  return { ok: true, data: { id: result.data.id } };
}

export async function updateItemAction(
  familyId: string,
  childId: string,
  itemId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => updateItem(user.id, familyId, itemId, itemFields(formData)), staleItem);
  if (result.ok) revalidateChild(familyId, childId);
  return result;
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
