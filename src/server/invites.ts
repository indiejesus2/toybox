import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { INVITE_TTL_DAYS, cleanEmail, inviteState } from "@/domain/invites";
import type { InviteState, InviteStatus } from "@/domain/invites";
import {
  canInvite,
  canReviewInvites,
  canSetInviteVisibility,
  inviteNeedsApproval,
} from "@/domain/membership";
import type { ChildAccess, Role } from "@/domain/permissions";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getActor } from "@/server/families";
import { appUrl } from "@/server/app-url";

const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_WINDOW_DAYS = 30;
const CONFLICT_MESSAGE = "This invite was just changed by someone else. Refresh to see the latest.";

export interface InviteVisibility {
  childAccess: ChildAccess;
  /** Ignored when childAccess is ALL. */
  childIds: string[];
}

export interface InviteSummary {
  id: string;
  email: string;
  role: Role;
  status: InviteStatus;
  state: InviteState;
  invitedByName: string;
  createdAt: Date;
  expiresAt: Date | null;
  /** Only set while the invite can be accepted. */
  link: string | null;
}

interface InviteRow {
  id: string;
  email: string;
  role: Role;
  status: InviteStatus;
  token: string;
  invitedByName: string;
  createdAt: Date;
  expiresAt: Date | null;
}

function summarize(invite: InviteRow, now = new Date()): InviteSummary {
  const state = inviteState(invite, now);
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    status: invite.status,
    state,
    invitedByName: invite.invitedByName,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    link: state === "open" ? appUrl(`/invite/${invite.token}`) : null,
  };
}

function expiryFromNow(): Date {
  return new Date(Date.now() + INVITE_TTL_DAYS * DAY_MS);
}

/** Returns the ids to store: none for ALL, otherwise the de-duplicated children, each checked against the family. */
async function checkVisibility(familyId: string, visibility: InviteVisibility): Promise<string[]> {
  if (visibility.childAccess === "ALL") return [];
  const ids = [...new Set(visibility.childIds)];
  const found = await prisma.child.count({ where: { familyId, id: { in: ids } } });
  if (found !== ids.length) throw new ValidationError("Choose children from this family.");
  return ids;
}

/** Email goes out after the commit: a delivery failure is logged and never fails the action. */
async function sendSafely(message: Parameters<typeof sendEmail>[0]): Promise<void> {
  try {
    await sendEmail(message);
  } catch (error) {
    console.error("Failed to send invite email", error);
  }
}

async function sendInviteEmail(
  invite: { email: string; token: string; invitedByName: string },
  familyName: string,
): Promise<void> {
  await sendSafely({
    to: invite.email,
    subject: `${invite.invitedByName} invited you to ${familyName} on Toybox`,
    text: `${invite.invitedByName} invited you to see ${familyName} on Toybox.\n\nAccept the invite: ${appUrl(`/invite/${invite.token}`)}\n\nThis link expires in ${INVITE_TTL_DAYS} days.`,
  });
}

async function sendApprovalRequests(
  familyId: string,
  familyName: string,
  inviterName: string,
  email: string,
): Promise<void> {
  const guardians = await prisma.membership.findMany({
    where: { familyId, role: "GUARDIAN" },
    select: { user: { select: { email: true } } },
  });
  for (const g of guardians) {
    await sendSafely({
      to: g.user.email,
      subject: `${inviterName} wants to invite ${email} to ${familyName}`,
      text: `Review it in Toybox: ${appUrl(`/families/${familyId}/members`)}`,
    });
  }
}

export async function createInvite(
  userId: string,
  familyId: string,
  input: { email: unknown; role: Role; visibility?: InviteVisibility },
): Promise<InviteSummary> {
  const actor = await getActor(userId, familyId);
  if (!canInvite(actor, input.role)) throw new ForbiddenError();
  if (input.visibility && !canSetInviteVisibility(actor)) throw new ForbiddenError();

  const email = cleanEmail(input.email);

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, memberships: { some: { familyId } } },
    select: { name: true },
  });
  if (existing) throw new ValidationError(`${existing.name} is already in this family.`);

  // Guardians always see every child, so a narrowed visibility is ignored for them.
  const visibility = input.role === "GUARDIAN" ? undefined : input.visibility;
  const childIds = visibility ? await checkVisibility(familyId, visibility) : [];
  const needsApproval = inviteNeedsApproval(actor);

  const [inviter, family] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    prisma.family.findUniqueOrThrow({ where: { id: familyId }, select: { name: true } }),
  ]);

  const invite = await prisma.$transaction(async (tx) => {
    await tx.invite.updateMany({
      where: { familyId, email, status: { in: ["PENDING_APPROVAL", "ACTIVE"] } },
      data: { status: "REVOKED" },
    });
    return tx.invite.create({
      data: {
        familyId,
        email,
        role: input.role,
        childAccess: visibility?.childAccess ?? "ALL",
        status: needsApproval ? "PENDING_APPROVAL" : "ACTIVE",
        token: randomBytes(24).toString("base64url"),
        invitedById: userId,
        invitedByName: inviter.name,
        expiresAt: needsApproval ? null : expiryFromNow(),
        visibleChildren: { create: childIds.map((childId) => ({ childId })) },
      },
    });
  });

  if (needsApproval) {
    await sendApprovalRequests(familyId, family.name, inviter.name, email);
  } else {
    await sendInviteEmail(invite, family.name);
  }
  return summarize(invite);
}

export async function listInvites(userId: string, familyId: string): Promise<InviteSummary[]> {
  const actor = await getActor(userId, familyId);
  let where: Prisma.InviteWhereInput;
  if (canReviewInvites(actor)) {
    where = {
      familyId,
      status: { not: "ACCEPTED" },
      createdAt: { gte: new Date(Date.now() - LIST_WINDOW_DAYS * DAY_MS) },
    };
  } else if (actor.role === "INVITER") {
    where = { familyId, invitedById: userId, status: { not: "ACCEPTED" } };
  } else {
    throw new ForbiddenError();
  }
  const invites = await prisma.invite.findMany({ where, orderBy: { createdAt: "desc" } });
  const now = new Date();
  return invites.map((i) => summarize(i, now));
}

/** Guardian-only access to an invite of this family. */
async function loadForReview(userId: string, familyId: string, inviteId: string) {
  const actor = await getActor(userId, familyId);
  if (!canReviewInvites(actor)) throw new ForbiddenError();
  const invite = await prisma.invite.findFirst({ where: { id: inviteId, familyId } });
  if (!invite) throw new NotFoundError();
  return invite;
}

export async function approveInvite(
  userId: string,
  familyId: string,
  inviteId: string,
  visibility?: InviteVisibility,
): Promise<InviteSummary> {
  const invite = await loadForReview(userId, familyId, inviteId);
  if (invite.role === "GUARDIAN") visibility = undefined;
  const childIds = visibility ? await checkVisibility(familyId, visibility) : null;

  const approved = await prisma.$transaction(async (tx) => {
    const { count } = await tx.invite.updateMany({
      where: { id: inviteId, familyId, status: "PENDING_APPROVAL" },
      data: {
        status: "ACTIVE",
        expiresAt: expiryFromNow(),
        ...(visibility ? { childAccess: visibility.childAccess } : {}),
      },
    });
    if (count === 0) throw new ConflictError(CONFLICT_MESSAGE);
    if (childIds) {
      await tx.inviteChild.deleteMany({ where: { inviteId } });
      await tx.inviteChild.createMany({ data: childIds.map((childId) => ({ inviteId, childId })) });
    }
    return tx.invite.findUniqueOrThrow({ where: { id: inviteId } });
  });

  const family = await prisma.family.findUniqueOrThrow({
    where: { id: familyId },
    select: { name: true },
  });
  await sendInviteEmail({ ...approved, invitedByName: invite.invitedByName }, family.name);
  return summarize(approved);
}

async function closeInvite(
  userId: string,
  familyId: string,
  inviteId: string,
  from: InviteStatus[],
  to: InviteStatus,
): Promise<void> {
  await loadForReview(userId, familyId, inviteId);
  const { count } = await prisma.invite.updateMany({
    where: { id: inviteId, familyId, status: { in: from } },
    data: { status: to },
  });
  if (count === 0) throw new ConflictError(CONFLICT_MESSAGE);
}

export async function declineInvite(userId: string, familyId: string, inviteId: string): Promise<void> {
  await closeInvite(userId, familyId, inviteId, ["PENDING_APPROVAL"], "DECLINED");
}

export async function revokeInvite(userId: string, familyId: string, inviteId: string): Promise<void> {
  await closeInvite(userId, familyId, inviteId, ["PENDING_APPROVAL", "ACTIVE"], "REVOKED");
}
