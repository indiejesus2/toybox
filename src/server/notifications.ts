import "server-only";
import { appUrl } from "@/server/config";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";

/**
 * Emails each guardian (except the actor) that a gift was marked as given, so they can confirm it.
 * Runs after the change has committed: failures are logged and never thrown.
 */
export async function notifyGiftGiven(itemId: string, actorUserId: string): Promise<void> {
  try {
    const item = await prisma.item.findUnique({
      where: { id: itemId },
      select: { name: true, fromName: true, child: { select: { name: true, familyId: true } } },
    });
    if (!item) return;
    const { familyId } = item.child;
    const plannerName = item.fromName ?? "Someone";
    const guardians = await prisma.membership.findMany({
      where: { familyId, role: "GUARDIAN", userId: { not: actorUserId } },
      select: { user: { select: { email: true } } },
    });
    const subject = `${plannerName} marked a gift for ${item.child.name} as given`;
    const text = `${plannerName} says they gave ${item.child.name} “${item.name}”.\n\nConfirm it in Toybox: ${appUrl(`/families/${familyId}`)}`;
    for (const g of guardians) {
      try {
        await sendEmail({ to: g.user.email, subject, text });
      } catch (error) {
        console.error("Failed to send gift-given email", error);
      }
    }
  } catch (error) {
    console.error("Failed to notify guardians of a given gift", error);
  }
}
