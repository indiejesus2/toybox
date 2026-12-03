import "server-only";
import { IsolationLevel, type PostgresTransactionContext } from "@prisma/orm-postgres/runtime";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Contract } from "@/prisma/contract";
import { assertKeepsAGuardian, canManageMembers, canSeeContactDetails } from "@/domain/membership";
import type { ChildAccess, Role } from "@/domain/permissions";
import { db } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getActor } from "@/server/families";
import { checkVisibility } from "@/server/invites";
import type { InviteVisibility } from "@/server/invites";

type Tx = PostgresTransactionContext<Contract>;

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
  const rows = await db()
    .orm.public.Membership.where({ familyId })
    .include("user", (u) => u.select("name", "email", "phone"))
    .include("visibleChildren", (v) => v.select("childId"))
    .all();
  return rows
    .map((m) => ({
      membershipId: m.id,
      name: m.user!.name,
      role: m.role,
      childAccess: showVisibility ? m.childAccess : null,
      visibleChildIds: showVisibility ? m.visibleChildren.map((v) => v.childId) : null,
      isYou: m.userId === userId,
      email: showContact ? m.user!.email : null,
      phone: showContact ? m.user!.phone : null,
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
  const target = await db()
    .orm.public.Membership.select("id", "userId", "role")
    .where({ id: membershipId, familyId })
    .first();
  if (!target) throw new NotFoundError();
  return target;
}

/**
 * Runs guardian-affecting changes serializably, so two concurrent demotions or
 * removals cannot both pass the "at least one guardian" check.
 */
async function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db().transaction(fn, { isolationLevel: IsolationLevel.Serializable });
  } catch (error) {
    if (isWriteConflict(error)) {
      throw new ConflictError("The family was just changed by someone else. Refresh to see the latest.");
    }
    throw error;
  }
}

/** A serialization failure (SQLSTATE 40001) or deadlock (40P01): the transaction was rolled back. */
function isWriteConflict(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "40001" || code === "40P01";
}

/** Revokes open invites this person sent in this family; `onlyRoles` limits it to invites for those roles. */
async function revokeOpenInvitesBy(tx: Tx, familyId: string, userId: string, onlyRoles?: Role[]): Promise<void> {
  await tx.orm.public.Invite
    .where((i) =>
      and(
        i.familyId.eq(familyId),
        i.invitedById.eq(userId),
        i.status.in(["PENDING_APPROVAL", "ACTIVE"]),
        ...(onlyRoles ? [i.role.in(onlyRoles)] : []),
      ),
    )
    .updateAll({ status: "REVOKED" });
}

async function guardianCount(tx: Tx, familyId: string): Promise<number> {
  const r = await tx.orm.public.Membership
    .where({ familyId, role: "GUARDIAN" })
    .aggregate((a) => ({ n: a.count() }));
  return r.n;
}

export async function changeRole(
  userId: string,
  familyId: string,
  membershipId: string,
  role: Role,
): Promise<void> {
  const target = await loadForManage(userId, familyId, membershipId);
  await inTransaction(async (tx) => {
    const current = await tx.orm.public.Membership
      .select("role", "userId")
      .where({ id: membershipId, familyId })
      .first();
    if (!current) throw new NotFoundError();
    if (current.role === "GUARDIAN" && role !== "GUARDIAN") {
      assertKeepsAGuardian(await guardianCount(tx, familyId), true);
    }
    // Guardians always see every child.
    await tx.orm.public.Membership.where({ id: target.id }).update(
      role === "GUARDIAN" ? { role, childAccess: "ALL" } : { role },
    );
    if (role === "GUARDIAN") await tx.orm.public.MembershipChild.where({ membershipId }).deleteAll();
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
  await db().transaction(async (tx) => {
    await tx.orm.public.Membership.where({ id: target.id }).update({ childAccess: visibility.childAccess });
    await tx.orm.public.MembershipChild.where({ membershipId }).deleteAll();
    await tx.orm.public.MembershipChild.createAll(childIds.map((childId) => ({ membershipId, childId })));
  });
}

/**
 * Deletes the membership and revokes the invites they sent that are still open; their gifts stay,
 * labelled by the name already stored on each item.
 */
async function deleteMembership(familyId: string, membershipId: string): Promise<void> {
  await inTransaction(async (tx) => {
    const target = await tx.orm.public.Membership
      .select("userId", "role")
      .where({ id: membershipId, familyId })
      .first();
    if (!target) throw new NotFoundError();
    if (target.role === "GUARDIAN") assertKeepsAGuardian(await guardianCount(tx, familyId), true);
    await tx.orm.public.MembershipChild.where({ membershipId }).deleteAll();
    await tx.orm.public.Membership.where({ id: membershipId }).delete();
    await revokeOpenInvitesBy(tx, familyId, target.userId);
    await tx.orm.public.Item
      .where((i) => and(i.fromUserId.eq(target.userId), i.child.some((c) => c.familyId.eq(familyId))))
      .updateAll({ fromUserId: null });
  });
}

export async function removeMember(userId: string, familyId: string, membershipId: string): Promise<void> {
  await loadForManage(userId, familyId, membershipId);
  await deleteMembership(familyId, membershipId);
}

export async function leaveFamily(userId: string, familyId: string): Promise<void> {
  const membership = await db()
    .orm.public.Membership.select("id")
    .where({ familyId, userId })
    .first();
  if (!membership) throw new NotFoundError();
  await deleteMembership(familyId, membership.id);
}
