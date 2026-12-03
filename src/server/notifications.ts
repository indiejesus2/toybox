import "server-only";
import { appUrl } from "@/server/config";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";

/**
 * Emails each guardian (except the actor) that a gift was marked as given, so they can confirm it.
 * When a guardian marks someone else's gift, the email names the guardian who did it.
 * Runs after the change has committed: failures are logged and never thrown.
 */
export async function notifyGiftGiven(itemId: string, actorUserId: string): Promise<void> {
  try {
    const item = await prisma.item.findUnique({
      where: { id: itemId },
      select: { name: true, fromName: true, fromUserId: true, child: { select: { name: true, familyId: true } } },
    });
    if (!item) return;
    const { familyId } = item.child;
    const childName = item.child.name;
    const plannerName = item.fromName ?? "Someone";
    const confirm = `Confirm it in Toybox: ${appUrl(`/families/${familyId}`)}`;
    let subject = `${plannerName} marked a gift for ${childName} as given`;
    let text = `${plannerName} says they gave ${childName} “${item.name}”.\n\n${confirm}`;
    if (item.fromUserId !== actorUserId) {
      const actor = await prisma.user.findUnique({ where: { id: actorUserId }, select: { name: true } });
      const actorName = actor?.name ?? "Someone";
      subject = `${actorName} marked a gift for ${childName} as given`;
      text = `${actorName} marked “${item.name}” from ${plannerName} as given to ${childName}.\n\n${confirm}`;
    }
    const guardians = await prisma.membership.findMany({
      where: { familyId, role: "GUARDIAN", userId: { not: actorUserId } },
      select: { user: { select: { email: true } } },
    });
    const results = await Promise.allSettled(guardians.map((g) => sendEmail({ to: g.user.email, subject, text })));
    for (const r of results) {
      if (r.status === "rejected") console.error("Failed to send gift-given email", r.reason);
    }
  } catch (error) {
    console.error("Failed to notify guardians of a given gift", error);
  }
}
