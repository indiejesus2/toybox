import "server-only";
import { cleanProfile } from "@/domain/profile";
import { prisma } from "@/server/db";
import { NotFoundError } from "@/server/errors";

export async function getProfile(userId: string): Promise<{ name: string; email: string; phone: string | null }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true, phone: true },
  });
  if (!user) throw new NotFoundError();
  return user;
}

/**
 * Saves the person's own name and phone. Gifts already planned keep the name they were planned
 * under (`fromName` is a snapshot).
 */
export async function updateProfile(userId: string, input: { name: unknown; phone: unknown }): Promise<void> {
  const { name, phone } = cleanProfile(input) as { name: string; phone: string | null };
  await prisma.user.update({ where: { id: userId }, data: { name, phone } });
}
