export type Role = "GUARDIAN" | "INVITER" | "MEMBER";
export type ChildAccess = "ALL" | "SELECTED";
export type ItemStatus = "HAS" | "PLANNED" | "GIVEN_PENDING";
/** The Item.category enum's members (the contract stores them as text). */
export type ItemCategory = "TOY" | "BOOK" | "GAME" | "OTHER";
export const ITEM_CATEGORIES = ["TOY", "BOOK", "GAME", "OTHER"] as const;

export interface Actor {
  userId: string;
  familyId: string;
  role: Role;
  childAccess: ChildAccess;
  visibleChildIds: string[];
}

export interface ItemRef {
  childId: string;
  status: ItemStatus;
  fromUserId: string | null;
}

const isGuardian = (a: Actor) => a.role === "GUARDIAN";

export function canViewChild(a: Actor, childId: string): boolean {
  if (isGuardian(a) || a.childAccess === "ALL") return true;
  return a.visibleChildIds.includes(childId);
}

export function canManageChildren(a: Actor): boolean {
  return isGuardian(a);
}

export function canAddHasItem(a: Actor, childId: string): boolean {
  return isGuardian(a) && canViewChild(a, childId);
}

export function canPlanGift(a: Actor, childId: string): boolean {
  return canViewChild(a, childId);
}

const isOwn = (a: Actor, item: ItemRef) => item.fromUserId === a.userId;

/** Also used for delete. */
export function canEditItem(a: Actor, item: ItemRef): boolean {
  if (!canViewChild(a, item.childId)) return false;
  if (isGuardian(a)) return true;
  return item.status === "PLANNED" && isOwn(a, item);
}

export function canMarkGiven(a: Actor, item: ItemRef): boolean {
  if (!canViewChild(a, item.childId) || item.status !== "PLANNED") return false;
  return isGuardian(a) || isOwn(a, item);
}

/** Also used for reject. */
export function canConfirmGiven(a: Actor, item: ItemRef): boolean {
  return (
    isGuardian(a) &&
    canViewChild(a, item.childId) &&
    item.status === "GIVEN_PENDING"
  );
}
