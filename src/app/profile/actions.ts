"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/action-errors";
import { updateProfile } from "@/server/profile";
import { requireUser } from "@/server/session";

export async function updateProfileAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData,
): Promise<ActionResult<unknown>> {
  const user = await requireUser();
  const result = await runAction(() =>
    updateProfile(user.id, { name: formData.get("name"), phone: formData.get("phone") }),
  );
  if (result.ok) {
    revalidatePath("/profile");
    revalidatePath("/families", "layout");
  }
  return result;
}
