import type { Actor, Role } from "@/domain/permissions";
import { canManageChildren, canViewChild } from "@/domain/permissions";
import { cleanName, cleanText, ValidationError } from "@/domain/validation";
import { prisma } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";

export async function getActor(userId: string, familyId: string): Promise<Actor> {
  const membership = await prisma.membership.findUnique({
    where: { familyId_userId: { familyId, userId } },
    include: { visibleChildren: { select: { childId: true } } },
  });
  if (!membership) throw new NotFoundError();
  return {
    userId,
    familyId,
    role: membership.role,
    childAccess: membership.childAccess,
    visibleChildIds: membership.visibleChildren.map((v) => v.childId),
  };
}

export async function createFamily(userId: string, input: { name: unknown }): Promise<{ id: string }> {
  const name = cleanName(input.name, "Family name", { min: 1, max: 100 });
  return prisma.family.create({
    data: { name, memberships: { create: { userId, role: "GUARDIAN", childAccess: "ALL" } } },
    select: { id: true },
  });
}

export async function listFamiliesForUser(
  userId: string,
): Promise<Array<{ id: string; name: string; role: Role }>> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    include: { family: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  return memberships.map((m) => ({ id: m.family.id, name: m.family.name, role: m.role }));
}

function parseBirthday(value: unknown): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const invalid = new ValidationError("Birthday must be a valid date");
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid;
  return date;
}

export async function addChild(
  userId: string,
  familyId: string,
  input: { name: unknown; birthday?: unknown },
): Promise<{ id: string }> {
  const actor = await getActor(userId, familyId);
  if (!canManageChildren(actor)) throw new ForbiddenError();
  const name = cleanText(input.name, "Child name", { min: 1, max: 100 });
  const birthday = parseBirthday(input.birthday);
  return prisma.child.create({ data: { familyId, name, birthday }, select: { id: true } });
}

export interface ChildSummary {
  id: string;
  name: string;
  birthday: Date | null;
  photoId: string | null;
  hasCount: number;
  plannedCount: number;
}

export async function getFamilyView(
  userId: string,
  familyId: string,
): Promise<{ family: { id: string; name: string }; actor: Actor; children: ChildSummary[] }> {
  const actor = await getActor(userId, familyId);
  const family = await prisma.family.findUnique({
    where: { id: familyId },
    select: { id: true, name: true },
  });
  if (!family) throw new NotFoundError();

  const children = await prisma.child.findMany({
    where: { familyId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { items: { select: { status: true } } },
  });

  return {
    family,
    actor,
    children: children
      .filter((c) => canViewChild(actor, c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        birthday: c.birthday,
        photoId: c.photoId,
        hasCount: c.items.filter((i) => i.status === "HAS").length,
        plannedCount: c.items.filter((i) => i.status !== "HAS").length,
      })),
  };
}
