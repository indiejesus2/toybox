import type { Actor, Role } from "@/domain/permissions";
import { canManageChildren, canViewChild } from "@/domain/permissions";
import { cleanName, cleanText, ValidationError } from "@/domain/validation";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";

export async function getActor(userId: string, familyId: string): Promise<Actor> {
  const membership = await db()
    .orm.public.Membership.where({ familyId, userId })
    .include("visibleChildren", (v) => v.select("childId"))
    .first();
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
  return db()
    .orm.public.Family.select("id")
    .create({
      name,
      memberships: (m) => m.create([{ userId, role: "GUARDIAN", childAccess: "ALL" }]),
    });
}

export async function listFamiliesForUser(
  userId: string,
): Promise<Array<{ id: string; name: string; role: Role }>> {
  const memberships = await db()
    .orm.public.Membership.where({ userId })
    .include("family", (f) => f.select("id", "name"))
    .orderBy((m) => m.createdAt.asc())
    .all();
  return memberships.map((m) => ({ id: m.family!.id, name: m.family!.name, role: m.role }));
}

function parseBirthday(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const invalid = new ValidationError("Birthday must be a valid date");
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid;
  return value;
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
  return db()
    .orm.public.Child.select("id")
    .create({ familyId, name, birthday });
}

export interface ChildSummary {
  id: string;
  name: string;
  birthday: Date | null;
  photoId: string | null;
  hasCount: number;
  plannedCount: number;
}

/** The contract stores a birthday as a calendar date string; the view keeps the Date it always was. */
function birthdayToDate(value: string | null): Date | null {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

export async function getFamilyView(
  userId: string,
  familyId: string,
): Promise<{ family: { id: string; name: string }; actor: Actor; children: ChildSummary[] }> {
  const actor = await getActor(userId, familyId);
  const family = await db()
    .orm.public.Family.select("id", "name")
    .first({ id: familyId });
  if (!family) throw new NotFoundError();

  const children = await db()
    .orm.public.Child.where({ familyId })
    .include("items", (i) => i.select("status"))
    .orderBy([(c) => c.createdAt.asc(), (c) => c.id.asc()])
    .all();

  return {
    family,
    actor,
    children: children
      .filter((c) => canViewChild(actor, c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        birthday: birthdayToDate(c.birthday),
        photoId: c.photoId,
        hasCount: c.items.filter((i) => i.status === "HAS").length,
        plannedCount: c.items.filter((i) => i.status !== "HAS").length,
      })),
  };
}
