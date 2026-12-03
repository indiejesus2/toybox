"use server";

import { revalidatePath } from "next/cache";
import { requiredPhoto } from "@/domain/photos";
import { runAction, type ActionResult } from "@/server/action-errors";
import { addChild } from "@/server/families";
import { removeChildPhoto, setChildPhoto } from "@/server/photos";
import { requireUser } from "@/server/session";

export async function addChildAction(
  familyId: string,
  _prev: ActionResult<unknown> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const result = await runAction(() =>
    addChild(user.id, familyId, { name: formData.get("name"), birthday: formData.get("birthday") }),
  );
  if (result.ok) revalidatePath(`/families/${familyId}`);
  return result;
}

function revalidateChildPhoto(familyId: string, childId: string) {
  revalidatePath(`/families/${familyId}`);
  revalidatePath(`/families/${familyId}/children/${childId}`);
}

export async function setChildPhotoAction(
  familyId: string,
  childId: string,
  _prev: ActionResult<unknown> | null,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(async () => {
    const file = requiredPhoto(formData.get("photo"));
    await setChildPhoto(user.id, familyId, childId, Buffer.from(await file.arrayBuffer()));
  });
  if (result.ok) revalidateChildPhoto(familyId, childId);
  return result;
}

export async function removeChildPhotoAction(familyId: string, childId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => removeChildPhoto(user.id, familyId, childId));
  if (result.ok) revalidateChildPhoto(familyId, childId);
  return result;
}
