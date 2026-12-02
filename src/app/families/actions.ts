"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAction, type ActionResult } from "@/server/action-errors";
import { createFamily } from "@/server/families";
import { requireUser } from "@/server/session";

export async function createFamilyAction(
  _prev: ActionResult<unknown> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const result = await runAction(() => createFamily(user.id, { name: formData.get("name") }));
  if (!result.ok) return result;
  revalidatePath("/families");
  redirect(`/families/${result.data.id}`);
}
