import type { Actor, ItemStatus } from "@/domain/permissions";
import { ITEM_CATEGORIES, type ItemCategory } from "@/domain/permissions";
import {
  canAddHasItem,
  canConfirmGiven,
  canEditItem,
  canMarkGiven,
  canPlanGift,
  canViewChild,
} from "@/domain/permissions";
import { describeDuplicate, findDuplicates } from "@/domain/duplicates";
import { cleanOptionalText, cleanText, cleanUrl, ValidationError } from "@/domain/validation";
import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { getActor } from "@/server/families";
import { notifyGiftGiven } from "@/server/notifications";
import { discardPhoto } from "@/server/photos";

/** Full item fields. `updateItem` replaces all of them: omitted optional fields become null. */
export interface ItemInput {
  name: unknown;
  note?: unknown;
  category?: unknown;
  url?: unknown;
}

export interface ItemView {
  id: string;
  childId: string;
  name: string;
  note: string | null;
  category: ItemCategory | null;
  url: string | null;
  status: ItemStatus;
  fromName: string | null;
  /** The planner has left the family: the name stays, the account link is gone. */
  fromFormer: boolean;
  givenAt: Date | null;
  photoId: string | null;
  isMine: boolean;
  canEdit: boolean;
  canMarkGiven: boolean;
  canConfirm: boolean;
}

interface CleanFields {
  name: string;
  note: string | null;
  category: ItemCategory | null;
  url: string | null;
  urlKey: string | null;
}

function cleanCategory(value: unknown): ItemCategory | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "string" && (ITEM_CATEGORIES as readonly string[]).includes(value)) {
    return value as ItemCategory;
  }
  throw new ValidationError("Category is not valid");
}

function cleanItemInput(input: ItemInput): CleanFields {
  const name = cleanText(input.name, "Item name", { min: 1, max: 200 });
  const note = cleanOptionalText(input.note, "Note", 1000);
  const category = cleanCategory(input.category);
  const link = cleanUrl(input.url);
  return { name, note, category, url: link?.url ?? null, urlKey: link?.urlKey ?? null };
}

interface ItemRow {
  id: string;
  childId: string;
  name: string;
  note: string | null;
  category: ItemCategory | null;
  url: string | null;
  status: ItemStatus;
  fromUserId: string | null;
  fromName: string | null;
  givenAt: Date | null;
  photoId: string | null;
}

function toView(actor: Actor, row: ItemRow): ItemView {
  return {
    id: row.id,
    childId: row.childId,
    name: row.name,
    note: row.note,
    category: row.category,
    url: row.url,
    status: row.status,
    fromName: row.fromName,
    fromFormer: row.fromName !== null && row.fromUserId === null,
    givenAt: row.givenAt,
    photoId: row.photoId,
    isMine: row.fromUserId === actor.userId,
    canEdit: canEditItem(actor, row),
    canMarkGiven: canMarkGiven(actor, row),
    canConfirm: canConfirmGiven(actor, row),
  };
}

async function loadVisibleChild(actor: Actor, familyId: string, childId: string) {
  const child = await db()
    .orm.public.Child.select("id", "name", "familyId")
    .first({ id: childId });
  if (!child || child.familyId !== familyId || !canViewChild(actor, child.id)) throw new NotFoundError();
  return child;
}

async function loadVisibleItem(actor: Actor, familyId: string, itemId: string) {
  const item = await db()
    .orm.public.Item.include("child", (c) => c.select("familyId"))
    .first({ id: itemId });
  if (!item || item.child?.familyId !== familyId || !canViewChild(actor, item.childId)) throw new NotFoundError();
  return item;
}

export async function getChildView(
  userId: string,
  familyId: string,
  childId: string,
): Promise<{ child: { id: string; name: string }; actor: Actor; has: ItemView[]; planned: ItemView[] }> {
  const actor = await getActor(userId, familyId);
  const child = await loadVisibleChild(actor, familyId, childId);
  const rows = await db()
    .orm.public.Item.where({ childId })
    .orderBy([(i) => i.createdAt.asc(), (i) => i.id.asc()])
    .all();
  const views = rows.map((r) => toView(actor, r));
  return {
    child: { id: child.id, name: child.name },
    actor,
    has: views.filter((v) => v.status === "HAS"),
    planned: views.filter((v) => v.status !== "HAS"),
  };
}

export async function addItem(
  userId: string,
  familyId: string,
  childId: string,
  input: ItemInput & { status: "HAS" | "PLANNED" },
  opts: { confirmDuplicate: boolean },
): Promise<{ ok: true; id: string } | { ok: false; duplicates: string[] }> {
  const actor = await getActor(userId, familyId);
  await loadVisibleChild(actor, familyId, childId);
  const allowed = input.status === "HAS" ? canAddHasItem(actor, childId) : canPlanGift(actor, childId);
  if (!allowed) throw new ForbiddenError();
  const fields = cleanItemInput(input);

  if (!opts.confirmDuplicate) {
    const existing = await db()
      .orm.public.Item.where((i) => i.child.some((c) => c.familyId.eq(familyId)))
      .select("id", "childId", "name", "urlKey", "status", "fromName")
      .include("child", (c) => c.select("name"))
      .orderBy([(i) => i.createdAt.asc(), (i) => i.id.asc()])
      .all();
    const matches = findDuplicates(
      { childId, name: fields.name, urlKey: fields.urlKey },
      existing.map(({ child, ...item }) => ({ ...item, childName: child!.name })),
      (id) => canViewChild(actor, id),
    );
    if (matches.length > 0) return { ok: false, duplicates: matches.map(describeDuplicate) };
  }

  let fromName: string | null = null;
  if (input.status === "PLANNED") {
    const user = await db().orm.public.User.select("name").first({ id: userId });
    fromName = user?.name ?? null;
  }
  const created = await db()
    .orm.public.Item.select("id")
    .create({
      childId,
      ...fields,
      status: input.status,
      fromUserId: input.status === "PLANNED" ? userId : null,
      fromName,
    });
  return { ok: true, id: created.id };
}

/** Replaces all item fields; omitted optional fields (note, category, url) become null. */
export async function updateItem(userId: string, familyId: string, itemId: string, input: ItemInput): Promise<void> {
  const actor = await getActor(userId, familyId);
  const item = await loadVisibleItem(actor, familyId, itemId);
  if (!canEditItem(actor, item)) throw new ForbiddenError();
  const fields = cleanItemInput(input);
  // Conditional on status so an edit cannot slip past a concurrent state change.
  const count = await db()
    .orm.public.Item.where((i) => and(i.id.eq(itemId), i.status.eq(item.status)))
    .updateAndCount(fields);
  if (count === 0) await throwStale(itemId);
}

export async function deleteItem(userId: string, familyId: string, itemId: string): Promise<void> {
  const actor = await getActor(userId, familyId);
  const item = await loadVisibleItem(actor, familyId, itemId);
  if (!canEditItem(actor, item)) throw new ForbiddenError();
  const count = await db()
    .orm.public.Item.where((i) => and(i.id.eq(itemId), i.status.eq(item.status), i.photoId.eq(item.photoId)))
    .deleteAndCount();
  if (count === 0) await throwStale(itemId);
  if (item.photoId) {
    try {
      await discardPhoto(item.photoId);
    } catch (err) {
      console.error(`Could not clean up photo ${item.photoId}`, err); // the item is already deleted
    }
  }
}

/** A conditional write matched nothing: the item is gone (NotFound) or changed underneath us (Conflict). */
async function throwStale(itemId: string): Promise<never> {
  const r = await db()
    .orm.public.Item.where({ id: itemId })
    .aggregate((a) => ({ n: a.count() }));
  if (r.n === 0) throw new NotFoundError();
  throw new ConflictError("This item was just changed by someone else. Refresh to see the latest.");
}

/**
 * Checks the role/ownership rule as if the item were in the expected status (so a stale
 * double-click yields Conflict rather than Forbidden), then applies a conditional update.
 */
async function transition(
  userId: string,
  familyId: string,
  itemId: string,
  from: ItemStatus,
  to: ItemStatus,
  allowed: (actor: Actor, ref: { childId: string; status: ItemStatus; fromUserId: string | null }) => boolean,
  extra: { givenAt?: Date } = {},
): Promise<void> {
  const actor = await getActor(userId, familyId);
  const item = await loadVisibleItem(actor, familyId, itemId);
  if (!allowed(actor, { childId: item.childId, status: from, fromUserId: item.fromUserId })) {
    throw new ForbiddenError();
  }
  const count = await db()
    .orm.public.Item.where((i) => and(i.id.eq(itemId), i.status.eq(from)))
    .updateAndCount({ status: to, ...extra });
  if (count === 0) await throwStale(itemId);
}

export async function markGiven(userId: string, familyId: string, itemId: string): Promise<void> {
  await transition(userId, familyId, itemId, "PLANNED", "GIVEN_PENDING", canMarkGiven);
  await notifyGiftGiven(itemId, userId);
}

export async function confirmGiven(userId: string, familyId: string, itemId: string): Promise<void> {
  await transition(userId, familyId, itemId, "GIVEN_PENDING", "HAS", canConfirmGiven, { givenAt: new Date() });
}

export async function rejectGiven(userId: string, familyId: string, itemId: string): Promise<void> {
  await transition(userId, familyId, itemId, "GIVEN_PENDING", "PLANNED", canConfirmGiven);
}

export async function listPendingConfirmations(
  userId: string,
  familyId: string,
): Promise<Array<ItemView & { childName: string }>> {
  const actor = await getActor(userId, familyId);
  if (actor.role !== "GUARDIAN") return [];
  const rows = await db()
    .orm.public.Item.where((i) => and(i.status.eq("GIVEN_PENDING"), i.child.some((c) => c.familyId.eq(familyId))))
    .include("child", (c) => c.select("name"))
    .orderBy([(i) => i.createdAt.asc(), (i) => i.id.asc()])
    .all();
  return rows
    .filter((r) => canViewChild(actor, r.childId))
    .map(({ child, ...row }) => ({ ...toView(actor, row), childName: child!.name }));
}
