import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { assertKeepsAGuardian, canManageMembers, canSeeContactDetails } from "@/domain/membership";
import type { ChildAccess, Role } from "@/domain/permissions";
import { prisma } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getActor } from "@/server/families";
import { checkVisibility } from "@/server/invites";
import type { InviteVisibility } from "@/server/invites";

export interface MemberView {
  membershipId: string;
  name: string;
  role: Role;
  /** Null unless the viewer manages members: who sees which child is for guardians only. */
  childAccess: ChildAccess | null;
  visibleChildIds: string[] | null;
  isYou: boolean;
  /** Null unless the viewer may see contact details. */
  email: string | null;
  phone: string | null;
}

const ROLE_ORDER: Record<Role, number> = { GUARDIAN: 0, INVITER: 1, MEMBER: 2 };

export async function listMembers(userId: string, familyId: string): Promise<MemberView[]> {
  const actor = await getActor(userId, familyId);
  const showContact = canSeeContactDetails(actor);
  const showVisibility = canManageMembers(actor);
  const rows = await prisma.membership.findMany({
    where: { familyId },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      visibleChildren: { select: { childId: true } },
    },
  });
  return rows
    .map((m) => ({
      membershipId: m.id,
      name: m.user.name,
      role: m.role,
      childAccess: showVisibility ? m.childAccess : null,
      visibleChildIds: showVisibility ? m.visibleChildren.map((v) => v.childId) : null,
      isYou: m.userId === userId,
      email: showContact ? m.user.email : null,
      phone: showContact ? m.user.phone : null,
    }))
    .sort(
      (a, b) =>
        ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        a.membershipId.localeCompare(b.membershipId),
    );
}

/** Guardian-only access to a membership of this family. */
async function loadForManage(userId: string, familyId: string, membershipId: string) {
  const actor = await getActor(userId, familyId);
  if (!canManageMembers(actor)) throw new ForbiddenError();
  const target = await prisma.membership.findFirst({
    where: { id: membershipId, familyId },
    select: { id: true, userId: true, role: true },
  });
  if (!target) throw new NotFoundError();
  return target;
}

/**
 * Runs guardian-affecting changes serializably, so two concurrent demotions or
 * removals cannot both pass the "at least one guardian" check.
 */
async function inTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (isWriteConflict(error)) {
      throw new ConflictError("The family was just changed by someone else. Refresh to see the latest.");
    }
    throw error;
  }
}

/**
 * A serialization failure (SQLSTATE 40001) or deadlock. Prisma reports one raised by a query as
 * P2034, but one raised at COMMIT reaches us as the adapter's raw DriverAdapterError.
 */
function isWriteConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  if (!(error instanceof Error) || error.name !== "DriverAdapterError") return false;
  const cause = (error as { cause?: { kind?: unknown } }).cause;
  return cause?.kind === "TransactionWriteConflict";
}

const OPEN_INVITE: Prisma.InviteWhereInput = { status: { in: ["PENDING_APPROVAL", "ACTIVE"] } };

/** Revokes open invites this person sent in this family; `onlyRoles` limits it to invites for those roles. */
async function revokeOpenInvitesBy(
  tx: Prisma.TransactionClient,
  familyId: string,
  userId: string,
  onlyRoles?: Role[],
): Promise<void> {
  await tx.invite.updateMany({
    where: { familyId, invitedById: userId, ...OPEN_INVITE, ...(onlyRoles ? { role: { in: onlyRoles } } : {}) },
    data: { status: "REVOKED" },
  });
}

async function guardianCount(tx: Prisma.TransactionClient, familyId: string): Promise<number> {
  return tx.membership.count({ where: { familyId, role: "GUARDIAN" } });
}

export async function changeRole(
  userId: string,
  familyId: string,
  membershipId: string,
  role: Role,
): Promise<void> {
  const target = await loadForManage(userId, familyId, membershipId);
  await inTransaction(async (tx) => {
    const current = await tx.membership.findFirst({
      where: { id: membershipId, familyId },
      select: { role: true, userId: true },
    });
    if (!current) throw new NotFoundError();
    if (current.role === "GUARDIAN" && role !== "GUARDIAN") {
      assertKeepsAGuardian(await guardianCount(tx, familyId), true);
    }
    // Guardians always see every child.
    const widen = role === "GUARDIAN" ? { childAccess: "ALL" as const } : {};
    await tx.membership.update({ where: { id: target.id }, data: { role, ...widen } });
    if (role === "GUARDIAN") await tx.membershipChild.deleteMany({ where: { membershipId } });
    // Invites they can no longer send stop working: members send none, inviters only member invites.
    if (role === "MEMBER") await revokeOpenInvitesBy(tx, familyId, current.userId);
    else if (role === "INVITER" && current.role === "GUARDIAN") {
      await revokeOpenInvitesBy(tx, familyId, current.userId, ["INVITER", "GUARDIAN"]);
    }
  });
}

export async function setChildVisibility(
  userId: string,
  familyId: string,
  membershipId: string,
  visibility: InviteVisibility,
): Promise<void> {
  const target = await loadForManage(userId, familyId, membershipId);
  if (target.role === "GUARDIAN") throw new ValidationError("Guardians always see every child.");
  const childIds = await checkVisibility(familyId, visibility);
  await prisma.$transaction(async (tx) => {
    await tx.membership.update({ where: { id: target.id }, data: { childAccess: visibility.childAccess } });
    await tx.membershipChild.deleteMany({ where: { membershipId } });
    await tx.membershipChild.createMany({ data: childIds.map((childId) => ({ membershipId, childId })) });
  });
}

/**
 * Deletes the membership and revokes the invites they sent that are still open; their gifts stay,
 * labelled by the name already stored on each item.
 */
async function deleteMembership(familyId: string, membershipId: string): Promise<void> {
  await inTransaction(async (tx) => {
    const target = await tx.membership.findFirst({
      where: { id: membershipId, familyId },
      select: { userId: true, role: true },
    });
    if (!target) throw new NotFoundError();
    if (target.role === "GUARDIAN") assertKeepsAGuardian(await guardianCount(tx, familyId), true);
    await tx.membershipChild.deleteMany({ where: { membershipId } });
    await tx.membership.delete({ where: { id: membershipId } });
    await revokeOpenInvitesBy(tx, familyId, target.userId);
    await tx.item.updateMany({
      where: { fromUserId: target.userId, child: { familyId } },
      data: { fromUserId: null },
    });
  });
}

export async function removeMember(userId: string, familyId: string, membershipId: string): Promise<void> {
  await loadForManage(userId, familyId, membershipId);
  await deleteMembership(familyId, membershipId);
}

export async function leaveFamily(userId: string, familyId: string): Promise<void> {
  const membership = await prisma.membership.findUnique({
    where: { familyId_userId: { familyId, userId } },
    select: { id: true },
  });
  if (!membership) throw new NotFoundError();
  await deleteMembership(familyId, membership.id);
}
