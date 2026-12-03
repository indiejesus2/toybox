import "server-only";
import { cleanProfile } from "@/domain/profile";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";

export async function getProfile(userId: string): Promise<{ name: string; email: string; phone: string | null }> {
  const user = await db()
    .orm.public.User.select("name", "email", "phone")
    .first({ id: userId });
  if (!user) throw new NotFoundError();
  return { name: user.name, email: user.email, phone: user.phone };
}

/**
 * Saves the person's own name and phone. Gifts already planned keep the name they were planned
 * under (`fromName` is a snapshot).
 */
export async function updateProfile(userId: string, input: { name: unknown; phone: unknown }): Promise<void> {
  const { name, phone } = cleanProfile(input) as { name: string; phone: string | null };
  await db()
    .orm.public.User.where({ id: userId })
    .update({ name, phone });
}
