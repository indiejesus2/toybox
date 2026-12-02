"use server";

import { redirect } from "next/navigation";
import { runAction } from "@/server/action-errors";
import { acceptInvite } from "@/server/invites";
import { requireUser } from "@/server/session";

/** Joins the family on success (redirecting there); otherwise returns the reason to show inline. */
export async function acceptInviteAction(token: string): Promise<{ message: string }> {
  const user = await requireUser();
  const result = await runAction(() => acceptInvite(user.id, token));
  if (!result.ok) return { message: "error" in result ? result.error : "Something went wrong." };
  if (!result.data.ok) return { message: result.data.message };
  redirect(`/families/${result.data.familyId}`);
}
