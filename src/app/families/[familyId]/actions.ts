"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/action-errors";
import { addChild } from "@/server/families";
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
