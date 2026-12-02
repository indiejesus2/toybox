"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAction } from "@/server/action-errors";
import { acceptInvite } from "@/server/invites";
import { requireUser } from "@/server/session";

/**
 * Joins the family on success (redirecting there); otherwise returns the reason to show inline.
 * `wrongEmail` means signing in with another account may help.
 */
export async function acceptInviteAction(token: string): Promise<{ message: string; wrongEmail: boolean }> {
  const user = await requireUser();
  const result = await runAction(() => acceptInvite(user.id, token));
  if (!result.ok) {
    return { message: "error" in result ? result.error : "Something went wrong.", wrongEmail: false };
  }
  if (!result.data.ok) return { message: result.data.message, wrongEmail: result.data.reason === "wrong_email" };
  // The new family should show up in the families list.
  revalidatePath("/families");
  redirect(`/families/${result.data.familyId}`);
}
